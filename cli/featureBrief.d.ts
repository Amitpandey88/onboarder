interface BriefFlags {
    file?: string;
    symbol?: string;
    revision?: string;
    goal?: string;
    maxFiles?: string;
    maxFileSize?: string;
    readConcurrency?: string;
}
export declare function runFeatureBrief(folder: string, flags: BriefFlags): Promise<string>;
export {};
