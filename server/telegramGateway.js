import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { botConfig, pollTelegram, telegramApi } from '../cli/telegram.js';
import { telegramWorkspace } from './telegramWorkspace.js';
const disabled = { configured: false, running: false, paired: false, github: false, username: '', projects: {} };
export class TelegramGateway {
    file;
    api;
    config;
    polling;
    pairing;
    error = '';
    queue = Promise.resolve();
    constructor(file, api = telegramApi) {
        this.file = file;
        this.api = api;
    }
    serialized(task) {
        const next = this.queue.then(task);
        this.queue = next.catch(() => { });
        return next;
    }
    status() {
        const config = this.config;
        const code = this.pairing && this.pairing.expires > Date.now() ? this.pairing.code : undefined;
        return { ...(config ? { configured: true, running: Boolean(this.polling), paired: Boolean(config.owner), github: config.github,
                username: config.username, projects: config.projects } : disabled), code, error: this.error };
    }
    start() {
        return this.serialized(async () => {
            try {
                const file = await fs.open(this.file);
                try {
                    const stat = await file.stat();
                    if (!stat.isFile() || stat.size > 65_536 || (process.platform !== 'win32' && (stat.mode & 0o077)))
                        throw new Error();
                    const saved = JSON.parse(await file.readFile('utf8'));
                    if (!/^[a-zA-Z0-9_]{3,64}$/.test(saved.username) || (saved.owner !== null && (!Number.isSafeInteger(saved.owner) || saved.owner < 1)))
                        throw new Error();
                    botConfig({ ONBOARDER_TELEGRAM_TOKEN: saved.token, ONBOARDER_TELEGRAM_USERS: '1', ONBOARDER_TELEGRAM_PROJECTS: JSON.stringify(saved.projects) });
                    this.config = saved;
                }
                finally {
                    await file.close();
                }
                this.run();
            }
            catch (error) {
                if (error.code !== 'ENOENT')
                    this.error = 'Could not load Telegram settings. Save your bot again.';
            }
        });
    }
    save(input) {
        return this.serialized(async () => {
            if (!input || typeof input !== 'object' || Array.isArray(input))
                throw new Error('Enter your Telegram bot settings.');
            const supplied = typeof input.token === 'string' ? input.token.trim() : '';
            const token = supplied || this.config?.token || '';
            if (token.length > 160)
                throw new Error('Enter a valid BotFather token.');
            const projectMap = input.projects ?? {};
            if (Object.keys(projectMap).length > 30 || JSON.stringify(projectMap).length > 20_000)
                throw new Error('Use up to 30 project aliases.');
            const verified = botConfig({ ONBOARDER_TELEGRAM_TOKEN: token, ONBOARDER_TELEGRAM_USERS: '1', ONBOARDER_TELEGRAM_PROJECTS: JSON.stringify(projectMap) });
            const changed = this.config?.token !== token;
            const signal = AbortSignal.timeout(15_000);
            let bot;
            try {
                bot = await this.api(token, 'getMe', {}, signal);
                const webhook = await this.api(token, 'getWebhookInfo', {}, signal);
                if (webhook.url)
                    throw new Error('webhook');
                if (bot.is_bot !== true || !/^[a-zA-Z0-9_]{3,64}$/.test(bot.username))
                    throw new Error();
            }
            catch (error) {
                throw new Error(error.message === 'webhook' ? 'This bot has an active webhook. Use a dedicated polling bot.' : 'Telegram could not verify this bot token.');
            }
            await this.halt();
            const config = { token, username: bot.username, owner: changed ? null : this.config?.owner ?? null, github: input.github === true, projects: Object.fromEntries(verified.projects) };
            await this.replace(config);
            this.config = config;
            if (changed)
                this.pairing = undefined;
            this.run();
            return this.status();
        });
    }
    pair() {
        return this.serialized(async () => {
            if (!this.config || !this.polling)
                throw new Error('Connect a running bot first.');
            // A new code re-pairs the owner and invalidates existing conversation sessions.
            await this.halt();
            const config = { ...this.config, owner: null };
            await this.replace(config);
            this.config = config;
            this.pairing = { code: randomInt(0, 100_000_000).toString().padStart(8, '0'), expires: Date.now() + 5 * 60_000 };
            this.run();
            return this.status();
        });
    }
    disconnect() {
        return this.serialized(async () => {
            await this.halt();
            try {
                await fs.unlink(this.file);
            }
            catch (error) {
                if (error.code !== 'ENOENT') {
                    if (this.config)
                        this.run();
                    throw error;
                }
            }
            this.config = undefined;
            this.pairing = undefined;
            this.error = '';
            return this.status();
        });
    }
    stop() { return this.serialized(() => this.halt()); }
    async halt() {
        const current = this.polling;
        this.polling = undefined;
        current?.abort.abort();
        await current?.done;
    }
    async replace(config) {
        try {
            await this.persist(config);
        }
        catch {
            if (this.config)
                this.run();
            throw new Error('Could not save Telegram settings on this machine.');
        }
    }
    async persist(config) {
        await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
        const temporary = this.file + '.' + randomBytes(12).toString('hex') + '.tmp';
        try {
            await fs.writeFile(temporary, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
            await fs.rename(temporary, this.file);
        }
        finally {
            await fs.unlink(temporary).catch(() => { });
        }
    }
    run() {
        const config = this.config;
        this.error = '';
        const abort = new AbortController();
        const dispatch = telegramWorkspace(() => this.config === undefined ? undefined : {
            owner: this.config.owner, github: this.config.github, projects: this.config.projects,
        }, async (code, id) => {
            // Do not wait on the configuration queue while a stop is awaiting this poll.
            if (!this.pairing || this.config !== config || config.owner || this.pairing.expires <= Date.now()
                || !/^\d{8}$/.test(code) || !timingSafeEqual(Buffer.from(code), Buffer.from(this.pairing.code)))
                return false;
            this.pairing = undefined;
            config.owner = id;
            try {
                await this.persist(config);
            }
            catch {
                config.owner = null;
                return false;
            }
            return true;
        }, (method, body, signal) => this.api(config.token, method, body, signal));
        const transport = botConfig({ ONBOARDER_TELEGRAM_TOKEN: config.token, ONBOARDER_TELEGRAM_USERS: '1' });
        const done = pollTelegram(transport, abort.signal, this.api, undefined, undefined, dispatch)
            .catch(() => { this.error = 'Polling stopped. Check the bot token, webhook, and whether another process is using this bot.'; })
            .finally(() => { if (this.polling?.abort === abort)
            this.polling = undefined; });
        this.polling = { abort, done };
    }
}
//# sourceMappingURL=telegramGateway.js.map