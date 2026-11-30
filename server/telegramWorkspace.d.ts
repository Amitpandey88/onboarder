import type { Update } from '../cli/telegram.js';
interface Scope {
    owner: number | null;
    github: boolean;
    projects: Record<string, string>;
}
type Api = (method: string, body: object, signal: AbortSignal) => Promise<unknown>;
export declare function telegramWorkspace(scope: () => Scope | undefined, pair: (code: string, id: number) => Promise<boolean>, api: Api): (update: Update, current: AbortSignal) => Promise<void>;
export {};
