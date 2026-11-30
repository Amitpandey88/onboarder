import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { hashText } from './agent/files.js';
export function digestSchedule(time, zone) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone) || zone.length > 64)
        return;
    try {
        const format = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        return { zone: format.resolvedOptions().timeZone, format };
    }
    catch {
        return;
    }
}
export function digestSlot(subscription, instant) {
    const schedule = digestSchedule(subscription.time, subscription.zone);
    if (!schedule)
        return;
    const parts = Object.fromEntries(schedule.format.formatToParts(instant).map(part => [part.type, part.value]));
    if (parts.hour + ':' + parts.minute >= subscription.time)
        return [parts.year, parts.month, parts.day].join('-');
}
const subscriptionKey = (user, alias) => hashText(user + ':' + alias);
const MAX_SUBSCRIPTIONS = 128;
const missing = (error) => error.code === 'ENOENT';
async function privateDirectory(path) {
    await mkdir(path, { recursive: true, mode: 0o700 });
    const info = await lstat(path);
    if (!info.isDirectory() || (info.mode & 0o077))
        throw new Error('Telegram state needs a private directory.');
}
async function syncDirectory(path) {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        await handle.sync();
    }
    finally {
        await handle.close();
    }
}
export class TelegramDigestStore {
    root;
    lastPruned = '';
    subscriptions;
    claims;
    constructor(root) {
        this.root = root;
        this.subscriptions = join(root, 'subscriptions');
        this.claims = join(root, 'claims');
    }
    async initialize() {
        await privateDirectory(this.root);
        await privateDirectory(this.subscriptions);
        await privateDirectory(this.claims);
        await syncDirectory(this.root);
    }
    async list() {
        const names = (await readdir(this.subscriptions)).filter(name => /^[a-f\d]{64}\.json$/.test(name)).sort();
        if (names.length > MAX_SUBSCRIPTIONS)
            throw new Error('Telegram digest subscription limit exceeded.');
        const subscriptions = [];
        for (const name of names) {
            try {
                const handle = await open(join(this.subscriptions, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
                try {
                    const info = await handle.stat();
                    if (!info.isFile() || info.size > 1024 || (info.mode & 0o077))
                        throw new Error('Invalid Telegram subscription file.');
                    const value = JSON.parse(await handle.readFile('utf8'));
                    if (!value || typeof value.user !== 'number' || !Number.isSafeInteger(value.user) || value.user <= 0 ||
                        typeof value.alias !== 'string' || !/^[\w-]{1,50}$/.test(value.alias) || typeof value.target !== 'string' || !/^[a-f\d]{64}$/.test(value.target) ||
                        typeof value.time !== 'string' || typeof value.zone !== 'string' || !digestSchedule(value.time, value.zone) ||
                        name !== subscriptionKey(value.user, value.alias) + '.json')
                        throw new Error('Invalid Telegram subscription.');
                    subscriptions.push(value);
                }
                finally {
                    await handle.close();
                }
            }
            catch (error) {
                if (!missing(error))
                    throw error;
            }
        }
        return subscriptions;
    }
    async save(subscription) {
        const name = subscriptionKey(subscription.user, subscription.alias) + '.json';
        const entries = await readdir(this.subscriptions);
        if (!entries.includes(name) && entries.filter(entry => /^[a-f\d]{64}\.json$/.test(entry)).length >= MAX_SUBSCRIPTIONS)
            throw new Error('Telegram digest subscription limit reached.');
        const pending = join(this.subscriptions, '.pending-' + randomUUID());
        const handle = await open(pending, 'wx', 0o600);
        try {
            try {
                await handle.writeFile(JSON.stringify(subscription) + '\n');
                await handle.sync();
            }
            finally {
                await handle.close();
            }
            await rename(pending, join(this.subscriptions, name));
            await syncDirectory(this.subscriptions);
        }
        finally {
            await unlink(pending).catch(error => { if (!missing(error))
                throw error; });
        }
    }
    async remove(user, alias) {
        try {
            await unlink(join(this.subscriptions, subscriptionKey(user, alias) + '.json'));
        }
        catch (error) {
            if (missing(error))
                return;
            throw error;
        }
        await syncDirectory(this.subscriptions);
    }
    async claimed(user, alias, date) {
        try {
            await lstat(join(this.claims, date, subscriptionKey(user, alias)));
            return true;
        }
        catch (error) {
            if (missing(error))
                return false;
            throw error;
        }
    }
    async claim(user, alias, date) {
        const day = join(this.claims, date);
        await privateDirectory(day);
        let handle;
        try {
            handle = await open(join(day, subscriptionKey(user, alias)), 'wx', 0o600);
        }
        catch (error) {
            if (error.code === 'EEXIST')
                return false;
            throw error;
        }
        try {
            await handle.sync();
        }
        finally {
            await handle.close();
        }
        await syncDirectory(day);
        await syncDirectory(this.claims);
        return true;
    }
    async prune(now) {
        const today = now.toISOString().slice(0, 10);
        if (this.lastPruned === today)
            return;
        const cutoff = new Date(now.getTime() - 35 * 86400_000).toISOString().slice(0, 10);
        for (const date of await readdir(this.claims)) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date < cutoff)
                await rm(join(this.claims, date), { recursive: true, force: true });
        }
        this.lastPruned = today;
    }
}
//# sourceMappingURL=telegramDigests.js.map