import { TelegramMobile, type TelegramMobileOptions } from './telegramMobile.js';
type Projects = Map<string, string>;
interface BotConfig {
    token: string;
    users: Set<number>;
    projects: Projects;
    access: Map<number, Projects>;
    mobile: TelegramMobileOptions;
}
export declare function botConfig(env: NodeJS.ProcessEnv): BotConfig;
export declare function repositoryReply(text: string, projects: Projects, signal: AbortSignal): Promise<string>;
export interface Update {
    callback_query?: {
        id: string;
        from: {
            id: number;
            is_bot?: boolean;
        };
        data?: string;
        message?: {
            chat?: {
                id: number;
                type: string;
            };
        };
    };
    update_id: number;
    message?: {
        chat?: {
            id: number;
            type: string;
        };
        from?: {
            id: number;
            is_bot?: boolean;
        };
        text?: string;
    };
}
export declare function respond(update: Update, config: BotConfig, signal: AbortSignal, reply?: typeof repositoryReply, mobile?: TelegramMobile): Promise<{
    chat_id: number;
    text: string;
    link_preview_options: {
        is_disabled: boolean;
    };
}>;
export declare class BotError extends Error {
    readonly status: number;
    readonly retryAfter: number;
    constructor(status: number, retryAfter: number);
}
export declare function telegramApi(token: string, method: string, body: object, signal: AbortSignal): Promise<any>;
export declare function pollTelegram(config: BotConfig, signal: AbortSignal, api?: typeof telegramApi, reply?: typeof repositoryReply, mobile?: TelegramMobile, dispatch?: (update: Update, signal: AbortSignal) => Promise<void>): Promise<void>;
export declare function telegramCommand(action: string): Promise<number>;
export {};
