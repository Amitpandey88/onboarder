import { telegramApi } from '../cli/telegram.js';
export declare class TelegramGateway {
    private file;
    private api;
    private config?;
    private polling?;
    private pairing?;
    private error;
    private queue;
    constructor(file: string, api?: typeof telegramApi);
    private serialized;
    status(): {
        configured: boolean;
        running: boolean;
        paired: boolean;
        github: boolean;
        username: string;
        projects: {};
        code: string;
        error: string;
    };
    start(): Promise<void>;
    save(input: {
        token?: unknown;
        github?: unknown;
        projects?: unknown;
    }): Promise<{
        configured: boolean;
        running: boolean;
        paired: boolean;
        github: boolean;
        username: string;
        projects: {};
        code: string;
        error: string;
    }>;
    pair(): Promise<{
        configured: boolean;
        running: boolean;
        paired: boolean;
        github: boolean;
        username: string;
        projects: {};
        code: string;
        error: string;
    }>;
    disconnect(): Promise<{
        configured: boolean;
        running: boolean;
        paired: boolean;
        github: boolean;
        username: string;
        projects: {};
        code: string;
        error: string;
    }>;
    stop(): Promise<void>;
    private halt;
    private replace;
    private persist;
    private run;
}
