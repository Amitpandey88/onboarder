export interface TelegramSubscription {
    user: number;
    alias: string;
    target: string;
    time: string;
    zone: string;
}
export declare function digestSchedule(time: string, zone: string): {
    zone: string;
    format: Intl.DateTimeFormat;
};
export declare function digestSlot(subscription: TelegramSubscription, instant: Date): string;
export declare class TelegramDigestStore {
    private root;
    private lastPruned;
    private readonly subscriptions;
    private readonly claims;
    constructor(root: string);
    initialize(): Promise<void>;
    list(): Promise<TelegramSubscription[]>;
    save(subscription: TelegramSubscription): Promise<void>;
    remove(user: number, alias: string): Promise<void>;
    claimed(user: number, alias: string, date: string): Promise<boolean>;
    claim(user: number, alias: string, date: string): Promise<boolean>;
    prune(now: Date): Promise<void>;
}
