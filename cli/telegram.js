import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { GithubClient, githubToken, repositoryFromRemote } from './agent/github.js';
import { GithubSourceReader } from './agent/gitSource.js';
import { languageFor } from '../shared/analyzer/languages/index.js';
import { openRepo, explainRepoFile, explainRepoFolder, resolveTarget, searchRepo } from './explorer/session.js';
import { createReport } from './explorer/report.js';
import { evidenceLabel } from '../shared/buildPrompt.js';
import { TelegramMobile, telegramMobileOptions } from './telegramMobile.js';
const HELP = [
    '/repos — configured projects', '/summary PROJECT — repository overview',
    '/ask PROJECT QUESTION — find files or ask about tests, languages or entry points',
    '/changes PROJECT — recent default-branch commits from GitHub',
    '/mobile — sourced questions and daily digest commands',
    'Use a configured alias, a public GitHub owner/repo, or a GitHub repository URL.',
].join('\n');
function validRepo(value) {
    return Boolean(value && repositoryFromRemote('https://github.com/' + value) === value);
}
export function botConfig(env) {
    const token = env.ONBOARDER_TELEGRAM_TOKEN || '';
    if (!/^\d+:[\w-]{20,}$/.test(token))
        throw new Error('Set ONBOARDER_TELEGRAM_TOKEN to the BotFather token.');
    const ids = (env.ONBOARDER_TELEGRAM_USERS || '').split(',').map(s => s.trim());
    if (ids.some(id => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))))
        throw new Error('Set ONBOARDER_TELEGRAM_USERS to comma-separated numeric Telegram user IDs.');
    let entries;
    try {
        entries = JSON.parse(env.ONBOARDER_TELEGRAM_PROJECTS || '{}');
    }
    catch {
        throw new Error('ONBOARDER_TELEGRAM_PROJECTS must be a JSON object.');
    }
    if (!entries || typeof entries !== 'object' || Array.isArray(entries))
        throw new Error('Expected a project alias map.');
    const projects = new Map();
    for (const [alias, target] of Object.entries(entries)) {
        if (!/^[\w-]{1,50}$/.test(alias) || typeof target !== 'string' || !(isAbsolute(target) || validRepo(target)))
            throw new Error('Use short project aliases mapped to absolute folders or GitHub owner/repo.');
        projects.set(alias, target);
    }
    const users = new Set(ids.map(Number));
    let grants;
    try {
        grants = JSON.parse(env.ONBOARDER_TELEGRAM_ACCESS || '{}');
    }
    catch {
        throw new Error('ONBOARDER_TELEGRAM_ACCESS must be a JSON object.');
    }
    if (!grants || typeof grants !== 'object' || Array.isArray(grants))
        throw new Error('Expected a Telegram user-to-alias map.');
    const access = new Map();
    for (const [id, aliases] of Object.entries(grants)) {
        if (!ids.includes(id) || !Array.isArray(aliases) || aliases.some(alias => typeof alias !== 'string' || !projects.has(alias)))
            throw new Error('Telegram grants must name allowed users and configured project aliases.');
        access.set(Number(id), new Map(aliases.map(alias => [alias, projects.get(alias)])));
    }
    if (!env.ONBOARDER_TELEGRAM_ACCESS && users.size === 1)
        access.set(Number(ids[0]), projects);
    if (users.size > 1 && access.size !== users.size)
        throw new Error('Set ONBOARDER_TELEGRAM_ACCESS for each user when sharing the bot.');
    return { token, users, projects, access, mobile: telegramMobileOptions(env, token) };
}
const visibleProjects = (config, user) => config.access.get(user) ?? new Map();
async function localAnswer(folder, question, signal) {
    const repo = await openRepo(folder, { signal });
    const report = createReport(repo);
    const entries = report.architecture.entryPoints.slice(0, 6).map(evidenceLabel).join(', ') || 'none detected';
    const langs = repo.languages.slice(0, 5).map(l => l.label).join(', ') || 'unknown';
    const coverage = report.scan.partial ? ' (partial scan)' : '';
    if (!question)
        return [report.repository.name + coverage, report.scan.parsedFiles + ' parsed files · ' + langs,
            'Entry points: ' + entries, 'Health ' + report.health.grade + ' · ' + report.security.findings + ' heuristic findings'].join('\n');
    const match = resolveTarget(repo, question);
    if (match.file)
        return explainRepoFile(repo, match.file);
    if (match.folder)
        return explainRepoFolder(repo, match.folder);
    if (/\b(?:entry|start|architecture)\b/i.test(question))
        return 'Scan entry points' + coverage + ': ' + entries;
    if (/\b(?:language|languages|stack)\b/i.test(question))
        return 'Languages in this checkout' + coverage + ': ' + langs;
    const words = question.match(/[\p{L}\p{N}_-]+/gu) || [];
    const query = words.filter(w => !/^(where|what|how|does|are|the|is|can|find|i|in|this)$/i.test(w)).join(' ');
    const paths = searchRepo(repo, query, { limit: 6 }).results.map(r => evidenceLabel(r.path));
    return paths.length ? 'Files matching your question' + coverage + ':\n' + paths.join('\n') : 'No indexed file matched. Try a symbol or filename.';
}
async function remoteAnswer(repository, question, changes, token, signal) {
    const client = new GithubClient(repository, { token, signal });
    if (changes) {
        const { data } = await client.request('/commits?per_page=5');
        if (!Array.isArray(data))
            throw new Error('GitHub returned an invalid commit list.');
        return [repository + ' · recent commits', ...data.map(c => String(c.sha).slice(0, 7) + ' ' + evidenceLabel(c.commit?.message?.split('\n')[0]))].join('\n');
    }
    const info = (await client.request('')).data;
    if (info.full_name?.toLowerCase() !== repository.toLowerCase())
        throw new Error('Invalid GitHub repository.');
    const summary = [info.full_name, evidenceLabel(info.description), 'Default branch: ' + evidenceLabel(info.default_branch), 'Primary language: ' + evidenceLabel(info.language || 'unknown')].filter(Boolean).join('\n');
    if (!question || !info.size)
        return summary;
    const language = /^[\w./@-]+$/.test(question) ? languageFor(question) : null;
    if (!language && /\b(?:summary|overview|languages?|branch)\b/i.test(question))
        return summary;
    const terms = (question.toLowerCase().match(/[a-z0-9_.-]{2,}/g) || [])
        .filter(term => !/^(?:where|what|are|the|how|does|can|find|which|this|work|code|for|and|is|in)$/.test(term));
    // A GitHub tree lists paths at one revision, so remote questions need no checkout.
    // Large trees can exceed the client's response budget. Fall back to the root.
    try {
        const query = new URLSearchParams({ sha: info.default_branch, per_page: '1' });
        const { data } = await client.request('/commits?' + query);
        const sha = Array.isArray(data) ? data[0]?.sha : '';
        if (/^[0-9a-f]{40}$/i.test(sha)) {
            if (language) {
                const file = await new GithubSourceReader(client).read(question, sha);
                const parsed = language.analyze(file.content, question);
                const outline = [...parsed.functions, ...parsed.classes].slice(0, 10)
                    .map(symbol => evidenceLabel(symbol.name) + (symbol.line ? ' (line ' + symbol.line + ')' : ''));
                const deps = parsed.imports.slice(0, 5).map(i => evidenceLabel(i.spec));
                return [repository + ' @ ' + sha.slice(0, 7), evidenceLabel(question) + ' · ' + language.label,
                    'Symbols: ' + (outline.join(', ') || 'none detected'), 'Imports: ' + (deps.join(', ') || 'none detected')].join('\n');
            }
            const snapshot = (await client.request('/git/trees/' + sha + '?recursive=1')).data;
            const matches = (snapshot.tree || []).filter(f => f.type === 'blob').map(f => {
                const path = f.path.toLowerCase();
                return { path: f.path, score: terms.filter(term => path.includes(term)).length };
            }).filter(f => f.score).sort((a, b) => b.score - a.score || a.path.length - b.path.length);
            if (matches.length)
                return [repository + ' @ ' + sha.slice(0, 7) + (snapshot.truncated ? ' (partial tree)' : ''),
                    'Files matching your question:', ...matches.slice(0, 8).map(f => evidenceLabel(f.path))].join('\n');
        }
    }
    catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof Error && error.message.includes('size limit')))
            throw error;
    }
    const { data } = await client.request('/contents');
    if (!Array.isArray(data))
        throw new Error('GitHub returned an invalid file listing.');
    const names = data.map(f => evidenceLabel(f.name));
    const matches = names.filter(name => terms.some(term => name.toLowerCase().includes(term)));
    return matches.length ? 'Matching root entries on ' + evidenceLabel(info.default_branch) + ':\n' + matches.slice(0, 12).join('\n')
        : 'Root entries on ' + evidenceLabel(info.default_branch) + ':\n' + names.slice(0, 15).join('\n') + '\nConfigure a local checkout for indexed code questions.';
}
export async function repositoryReply(text, projects, signal) {
    const [command, project = '', ...words] = text.trim().slice(0, 700).split(/\s+/);
    if (command === '/repos')
        return [...projects.keys()].join('\n') || 'Use a public GitHub owner/repo, a GitHub repository URL, or configure a project alias on the host.';
    if (!['/summary', '/ask', '/changes'].includes(command))
        return HELP;
    const alias = projects.get(project);
    const target = alias || (validRepo(project) ? project : repositoryFromRemote(project));
    if (!target)
        return 'Choose an alias from /repos or specify a GitHub owner/repo or repository URL.';
    const question = command === '/ask' ? words.join(' ') : '';
    if (command === '/ask' && !question)
        return 'Use /ask PROJECT followed by a question or filename.';
    if (isAbsolute(target)) {
        if (command === '/changes')
            return 'Use /changes owner/repo or an alias mapped to GitHub.';
        return localAnswer(target, question, signal);
    }
    return remoteAnswer(target, question, command === '/changes', alias ? githubToken() : '', signal);
}
export async function respond(update, config, signal, reply = repositoryReply, mobile) {
    const m = update.message;
    if (m?.chat?.type !== 'private' || m.from?.is_bot || !config.users.has(m.from?.id) || m.chat.id !== m.from.id || typeof m.text !== 'string')
        return;
    let text;
    try {
        text = await mobile?.command(m.from.id, m.text, signal) ?? await reply(m.text, visibleProjects(config, m.from.id), signal);
    }
    catch {
        signal.throwIfAborted();
        text = 'Could not read this project. Check the alias, checkout, GitHub access or API rate limit.';
    }
    return telegramMessage(m.chat.id, text);
}
function telegramMessage(chat, text) {
    return { chat_id: chat, text: text.slice(0, 3900), link_preview_options: { is_disabled: true } };
}
export class BotError extends Error {
    status;
    retryAfter;
    constructor(status, retryAfter) {
        super('Telegram returned HTTP ' + status + '.');
        this.status = status;
        this.retryAfter = retryAfter;
    }
}
export async function telegramApi(token, method, body, signal) {
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
        ...(body instanceof FormData ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok)
        throw new BotError(json.error_code || res.status, Number(json.parameters?.retry_after) || 0);
    return json.result;
}
export async function pollTelegram(config, signal, api = telegramApi, reply = repositoryReply, mobile, dispatch) {
    let offset = 0, backoff = 1;
    while (!signal.aborted) {
        try {
            const updates = await api(config.token, 'getUpdates', { offset, timeout: 25, limit: 10, allowed_updates: dispatch ? ['message', 'callback_query'] : ['message'] }, signal);
            for (const update of updates) {
                if (!Number.isSafeInteger(update.update_id) || update.update_id < offset)
                    continue;
                if (dispatch) {
                    try {
                        await dispatch(update, signal);
                    }
                    catch (err) {
                        if (!(err instanceof BotError && [400, 403].includes(err.status)))
                            throw err;
                    }
                    offset = update.update_id + 1;
                    continue;
                }
                const body = await respond(update, config, signal, reply, mobile);
                if (body) {
                    try {
                        await api(config.token, 'sendMessage', body, signal);
                    }
                    catch (err) {
                        if (!(err instanceof BotError && [400, 403].includes(err.status)))
                            throw err;
                    }
                }
                offset = update.update_id + 1;
            }
            backoff = 1;
            // A successful empty poll confirms the previous offset. Long-idle bots
            // can receive a newly randomized update ID after a week.
            if (!updates.length)
                offset = 0;
            if (mobile && !signal.aborted) {
                try {
                    await mobile.deliver((user, text) => api(config.token, 'sendMessage', telegramMessage(user, text), AbortSignal.any([signal, AbortSignal.timeout(8000)])), signal);
                }
                catch {
                    if (!signal.aborted)
                        console.error('Telegram could not read or update its digest state.');
                }
            }
        }
        catch (err) {
            if (signal.aborted)
                break;
            if (err instanceof BotError && [401, 404, 409].includes(err.status))
                throw new Error('Telegram rejected polling. Check the token, existing webhook and other running bot instances.');
            const wait = Math.max(backoff, err instanceof BotError ? err.retryAfter : 0);
            console.error('Telegram temporarily unavailable. Retrying in ' + wait + 's.');
            await delay(wait * 1000, undefined, { signal }).catch(() => { });
            backoff = Math.min(backoff * 2, 60);
        }
    }
}
export async function telegramCommand(action) {
    if (!['run', 'check'].includes(action))
        throw new Error('Use onboarder telegram check or onboarder telegram run.');
    const config = botConfig(process.env);
    const mobile = new TelegramMobile(config.mobile, user => visibleProjects(config, user));
    const controller = new AbortController(), stop = () => controller.abort();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try {
        const bot = await telegramApi(config.token, 'getMe', {}, controller.signal);
        const webhook = await telegramApi(config.token, 'getWebhookInfo', {}, controller.signal);
        if (webhook.url)
            throw new Error('This bot already uses a webhook. Use a dedicated polling bot.');
        await mobile.initialize();
        console.log('Connected to @' + bot.username + ' · ' + config.users.size + ' allowed users · ' + config.projects.size + ' project aliases.');
        if (action === 'run')
            await pollTelegram(config, controller.signal, telegramApi, repositoryReply, mobile);
        return 0;
    }
    finally {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
    }
}
//# sourceMappingURL=telegram.js.map