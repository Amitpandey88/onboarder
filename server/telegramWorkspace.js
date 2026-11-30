import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GithubClient, repositoryFromRemote } from '../cli/agent/github.js';
import { redact, runProcess, terminalText } from '../cli/agent/process.js';
import { explainRepoFile, explainRepoFolder, explainRepoOverview, openRepo, resolveTarget, searchRepo } from '../cli/explorer/session.js';
import { docs } from '../cli/explorer/advanced.js';
import { buildPrompt } from '../shared/buildPrompt.js';
import { accountRepos, GithubSignInRequired, localCredential } from './githubAccount.js';
import { isolatedEnvironment } from './security/environment.js';
import { telegramGraph } from './telegramGraph.js';
import { runReview } from './review.js';
const actions = [
    ['Overview', 'summary'], ['Explain', 'explain'], ['Read docs', 'docs'], ['Dependency graph', 'graph'], ['Find files', 'find'],
    ['Read code', 'file'], ['Health', 'health'], ['Tour', 'tour'], ['Build prompt', 'prompt'], ['Recent changes', 'changes'], ['Working review', 'review'],
];
const clean = (text) => redact(terminalText(text)).replace(/\b\d{6,}:[\w-]{20,}\b/g, '[redacted]');
const eligibleFile = (file) => !file.split('/').some(part => part.startsWith('.') || /^(?:AGENTS\.md|PROJECT_MEMORY\.md|.*\.telegram\.json|.*\.(?:pem|key|p12|pfx))$/i.test(part));
async function withRepo(project, signal, fn) {
    if (path.isAbsolute(project.target))
        return fn(await openRepo(project.target, { signal, maxFiles: 2500 }));
    const token = project.account ? await localCredential() : '';
    const client = new GithubClient(project.target, { token, signal });
    const { data } = await client.request('');
    const info = data;
    if (info.full_name?.toLowerCase() !== project.target.toLowerCase() || !Number.isFinite(info.size) || info.size > 100_000) {
        throw new Error('Repository exceeds the Telegram scan limit. Add an existing local checkout in settings.');
    }
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-telegram-'));
    try {
        const env = {
            ...isolatedEnvironment(), GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull, GIT_TERMINAL_PROMPT: '0',
            ...(token ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
                GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64') } : {}),
        };
        const clone = await runProcess('git', ['-c', 'core.hooksPath=' + os.devNull, '-c', 'http.followRedirects=false',
            '-c', 'protocol.file.allow=never', 'clone', '--depth=1', '--single-branch', '--no-tags', '--',
            'https://github.com/' + project.target + '.git', path.join(root, 'repo')], { cwd: root, env, signal, timeoutMs: 45_000 });
        if (clone.code !== 0)
            throw new Error('Could not open this GitHub repository.');
        return await fn(await openRepo(path.join(root, 'repo'), { signal, maxFiles: 2500 }));
    }
    finally {
        await fs.rm(root, { recursive: true, force: true });
    }
}
async function readText(repo, file) {
    if (!eligibleFile(file) || !repo.scan.allFiles.includes(file))
        throw new Error('Choose a file from the repository index.');
    const abs = path.join(repo.root, file);
    const root = await fs.realpath(repo.root);
    if (await fs.realpath(abs) !== path.join(root, file))
        throw new Error('Choose a regular file inside the repository.');
    const handle = await fs.open(abs);
    try {
        if (!(await handle.stat()).isFile())
            throw new Error('Choose a regular text file.');
        const buffer = Buffer.alloc(48 * 1024);
        const { bytesRead } = await handle.read(buffer);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead), { stream: bytesRead === buffer.length });
        if (text.includes('\0'))
            throw new Error('This file is not a UTF-8 text file.');
        return file + '\n\n' + text + (bytesRead === buffer.length ? '\n\n[Excerpt]' : '');
    }
    finally {
        await handle.close();
    }
}
export function telegramWorkspace(scope, pair, api) {
    const callbacks = new Map();
    let project, pending = '', pendingUntil = 0, failedPairings = 0;
    let signal, sender;
    const send = (text, rows) => api('sendMessage', { chat_id: sender, text: clean(text).trim().slice(0, 3900) || 'No content.',
        protect_content: true, link_preview_options: { is_disabled: true }, ...(rows ? { reply_markup: { inline_keyboard: rows } } : {}) }, signal);
    const button = (text, task) => {
        if (callbacks.size >= 150)
            callbacks.delete(callbacks.keys().next().value);
        const key = randomBytes(12).toString('hex');
        callbacks.set(key, task);
        return { text: [...text].slice(0, 55).join(''), callback_data: key };
    };
    const home = () => {
        pending = '';
        return send('Onboarder · Choose a repository', [[button('Saved projects', projects), ...(scope()?.github ? [button('My GitHub repos', () => github(1))] : [])],
            [button('Open a GitHub URL', () => prompt('open', 'Send a public GitHub repository URL or owner/repo.'))]]);
    };
    function projects() {
        const items = Object.entries(scope()?.projects || {});
        return send(items.length ? 'Saved projects' : 'Add project aliases in Onboarder’s Telegram settings.', [...items.map(([name, target]) => [button(name, () => select({ name, target }))]), [button('Home', home)]]);
    }
    async function github(page, section = 0) {
        if (!scope()?.github)
            return home();
        let data;
        try {
            data = await accountRepos(page, undefined, (url, options) => fetch(url, { ...options, signal: AbortSignal.any([signal, options.signal]) }));
        }
        catch (error) {
            return send(error instanceof GithubSignInRequired ? 'Connect GitHub on the machine running the gateway, then open My GitHub repos again.' : 'GitHub repositories are unavailable. Try again.', [[button('Home', home)]]);
        }
        const pageSize = 6;
        section = section < 0 ? Math.max(0, Math.ceil(data.repos.length / pageSize) - 1) : section;
        const start = section * pageSize;
        const rows = data.repos.slice(start, start + pageSize);
        const navigation = [
            ...(section > 0 ? [button('‹ Previous', () => github(page, section - 1))] :
                page > 1 ? [button('‹ Previous', () => github(page - 1, -1))] : []),
            ...(start + pageSize < data.repos.length ? [button('Next ›', () => github(page, section + 1))] :
                data.more ? [button('Next ›', () => github(page + 1))] : []),
        ];
        const text = rows.map(repo => repo.name + (repo.private ? ' · Private' : '') + '\n' + (repo.description || 'No description').slice(0, 120));
        return send('@' + data.login + ' · My GitHub repositories\n\n' + (text.join('\n\n') || 'No repositories.'), [...rows.map(repo => [button(repo.name, () => scope()?.github ? select({ name: repo.name, target: repo.name, account: true }) : home())]),
            ...(navigation.length ? [navigation] : []), [button('Home', home)]]);
    }
    function select(next) {
        project = next;
        return projectMenu();
    }
    function projectMenu() {
        pending = '';
        const selected = project;
        if (!selected)
            return home();
        const options = actions.filter(([, action]) => action !== 'review' || path.isAbsolute(selected.target))
            .map(([label, action]) => button(label, () => { project = selected; return actionInput(action); }));
        const rows = [];
        for (let i = 0; i < options.length; i += 2)
            rows.push(options.slice(i, i + 2));
        return send(selected.name + '\nChoose an action.', [...rows, [button('Switch repository', home)]]);
    }
    function prompt(action, text) {
        pending = action;
        pendingUntil = Date.now() + 10 * 60_000;
        return send(text, [[button('Cancel', projectMenu)]]);
    }
    function actionInput(action) {
        const prompts = {
            explain: 'Send a filename, folder, or question about the repository.',
            find: 'Send a filename or symbol to find.',
            file: 'Send a file path to read.',
        };
        return prompts[action] ? prompt(action, prompts[action]) : execute(action, '');
    }
    async function execute(action, query) {
        pending = '';
        const selected = project;
        if (!selected || (selected.account && !scope()?.github))
            return home();
        if (selected.target !== scope()?.projects[selected.name] && path.isAbsolute(selected.target))
            return home();
        const back = [[button('Repository actions', () => select(selected)), button('Home', home)]];
        await api('sendChatAction', { chat_id: sender, action: action === 'graph' ? 'upload_photo' : 'typing' }, signal)
            .catch(() => { });
        let result;
        try {
            const work = AbortSignal.any([signal, AbortSignal.timeout(85_000)]);
            if (action === 'changes' && !path.isAbsolute(selected.target)) {
                const client = new GithubClient(selected.target, { token: selected.account ? await localCredential() : '', signal: work });
                const { data } = await client.request('/commits?per_page=5');
                result = (Array.isArray(data) ? data : []).map(row => String(row.sha).slice(0, 7) + '  ' + row.commit?.message?.split('\n')[0]).join('\n') || 'No commits found.';
            }
            else
                result = await withRepo(selected, work, async (repo) => {
                    switch (action) {
                        case 'graph': return telegramGraph(repo.facts.folderEdges);
                        case 'docs': {
                            if (query)
                                return readText(repo, query);
                            const readme = repo.scan.allFiles.find(file => /^readme(?:\.(?:md|mdx|rst|txt))?$/i.test(file));
                            return readme ? readText(repo, readme) : docs(repo, {});
                        }
                        case 'explain': {
                            const found = resolveTarget(repo, query);
                            if (found.file && eligibleFile(found.file.path))
                                return explainRepoFile(repo, found.file);
                            if (found.folder)
                                return explainRepoFolder(repo, found.folder);
                            const matches = searchRepo(repo, query, { limit: 8 }).results.filter(row => eligibleFile(row.path));
                            return matches.length ? 'Matching files\n' + matches.map(row => row.path).join('\n') : explainRepoOverview(repo);
                        }
                        case 'file': return readText(repo, query);
                        case 'find': return searchRepo(repo, query, { limit: 12 }).results.filter(row => eligibleFile(row.path)).map(row => row.path).join('\n') || 'No matching files.';
                        case 'health': return ['Repository health', 'Grade ' + repo.health.grade, repo.scan.stats.filesParsed + ' parsed files',
                            repo.security.total + ' heuristic findings'].join('\n');
                        case 'tour': return repo.tour.map(stop => stop.path + ' · ' + stop.why).join('\n') || 'No tour stops found.';
                        case 'prompt': return buildPrompt(repo, 'Understand and extend this repository');
                        case 'changes': {
                            const log = await runProcess('git', ['log', '-5', '--format=%h %s'], { signal, cwd: repo.root, timeoutMs: 5000, maxBytes: 8192 });
                            return log.code === 0 ? log.stdout : 'Commit history is unavailable.';
                        }
                        case 'review': {
                            const report = await runReview(repo.root, { mode: 'working', signal });
                            return [report.stats.filesChanged + ' changed files · ' + report.findings.length + ' findings',
                                ...report.findings.slice(0, 12).map(finding => finding.severity + ' · ' + finding.path + ':' + finding.line + '\n' + finding.message)].join('\n\n');
                        }
                        default: return explainRepoOverview(repo);
                    }
                });
        }
        catch {
            signal.throwIfAborted();
            return send('Could not complete this action. Check the repository, file path, or GitHub access and try again.', back);
        }
        if (!result)
            return send('No cross-folder imports were detected.', back);
        if (typeof result === 'string') {
            if (result.length <= 3900)
                return send(result, back);
            const document = new FormData();
            document.set('chat_id', String(sender));
            const filename = action === 'docs' || action === 'prompt' ? action + '.md' : action + '.txt';
            document.set('document', new Blob([clean(result).slice(0, 60_000)], { type: 'text/plain' }), filename);
            document.set('caption', clean(selected.name) + ' · ' + (actions.find(([, name]) => name === action)?.[0] || 'Repository output'));
            document.set('protect_content', 'true');
            document.set('reply_markup', JSON.stringify({ inline_keyboard: back }));
            return api('sendDocument', document, signal);
        }
        const image = new FormData();
        image.set('chat_id', String(sender));
        image.set('photo', new Blob([new Uint8Array(result.png)], { type: 'image/png' }), 'dependencies.png');
        image.set('caption', clean(result.caption));
        image.set('protect_content', 'true');
        image.set('reply_markup', JSON.stringify({ inline_keyboard: back }));
        return api('sendPhoto', image, signal);
    }
    return async (update, current) => {
        const callback = update.callback_query;
        const chat = callback?.message?.chat || update.message?.chat;
        const from = callback?.from || update.message?.from;
        const config = scope();
        if (!config || !chat || chat.type !== 'private' || !from || from.is_bot || chat.id !== from.id || !Number.isSafeInteger(from.id) || from.id < 1)
            return;
        const message = update.message?.text?.trim().slice(0, 700) || '';
        signal = current;
        sender = from.id;
        if (config.owner !== from.id) {
            if (!config.owner && message === '/start') {
                await send('Open Telegram settings in Onboarder, request a pairing code, and send the displayed /pair command here.');
            }
            if (!config.owner && message.startsWith('/pair ') && failedPairings < 100) {
                if (await pair(message.slice(6).trim(), sender)) {
                    callbacks.clear();
                    project = undefined;
                    await home();
                }
                else
                    failedPairings++;
            }
            return;
        }
        if (callback) {
            await api('answerCallbackQuery', { callback_query_id: callback.id }, signal);
            const task = callbacks.get(callback.data || '');
            if (task)
                await task();
            else
                await home();
            return;
        }
        const [command, ...words] = message.split(/\s+/);
        const query = words.join(' ');
        if (['/start', '/menu', '/help'].includes(command)) {
            await home();
            return;
        }
        if (command === '/repos') {
            await projects();
            return;
        }
        if (command === '/github') {
            await github(1);
            return;
        }
        if (command === '/cancel') {
            await projectMenu();
            return;
        }
        if (command === '/open' || (pending === 'open' && pendingUntil > Date.now())) {
            const value = command === '/open' ? query : message;
            const repository = repositoryFromRemote(value.includes('://') ? value : 'https://github.com/' + value);
            if (repository)
                await select({ name: repository, target: repository });
            else
                await prompt('open', 'Send a GitHub HTTPS URL or owner/repo.');
            return;
        }
        const action = command.slice(1);
        if (command.startsWith('/') && actions.some(([, name]) => name === action)) {
            if (action === 'review' && !path.isAbsolute(project?.target || '')) {
                await send('Working review requires a saved local checkout.');
                return;
            }
            if (query)
                await execute(action, query);
            else
                await actionInput(action);
        }
        else if (pending && pendingUntil > Date.now() && message) {
            const next = pending;
            pending = '';
            await execute(next, message);
        }
        else if (project && message && !message.startsWith('/'))
            await execute('explain', message);
        else
            await projectMenu();
    };
}
//# sourceMappingURL=telegramWorkspace.js.map