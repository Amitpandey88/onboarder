export interface TelegramEvidence {
    revision: string;
    partial: boolean;
    excerpts: {
        path: string;
        from: number;
        to: number;
        text: string;
    }[];
}
export declare function safeTelegramText(text: string, credentials?: readonly string[]): string;
export declare function telegramRevision(target: string, signal: AbortSignal): Promise<string>;
export declare function telegramEvidence(target: string, question: string, signal: AbortSignal, credentials: readonly string[]): Promise<TelegramEvidence>;
export declare function telegramDigest(target: string, signal: AbortSignal, credentials: readonly string[]): Promise<string>;
