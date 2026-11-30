interface Provider {
    baseUrl: string;
    model: string;
    apiKey: string;
    label: string;
}
export interface TelegramMobileOptions {
    provider?: Provider;
    state?: string;
    token: string;
}
type VisibleProjects = (user: number) => Map<string, string>;
type SendDigest = (user: number, text: string) => Promise<unknown>;
export declare function telegramMobileOptions(env: NodeJS.ProcessEnv, token: string): TelegramMobileOptions;
export declare class TelegramMobile {
    private projects;
    private now;
    private pending;
    private previous;
    private failures;
    private readonly store?;
    private readonly credentials;
    private readonly provider?;
    constructor(options: TelegramMobileOptions, projects: VisibleProjects, now?: () => Date);
    initialize(): Promise<void>;
    private prune;
    private remember;
    private stage;
    command(user: number, input: string, signal: AbortSignal): Promise<string | undefined>;
    deliver(send: SendDigest, signal: AbortSignal): Promise<void>;
}
export {};
