export type PickerResult = {
    done: true;
    target: string | null;
    message: string;
} | {
    done: false;
    message: string;
};
/** A prompt-driven folder picker that can share an existing readline session. */
export declare class SourcePicker {
    private notify;
    private mode;
    private location;
    private page;
    private directories;
    private readonly pageSize;
    private account?;
    private githubPage;
    private needsLogin;
    private readonly controller;
    constructor(start?: string, notify?: (...data: any[]) => void);
    cancel(): void;
    openGithub(): Promise<string>;
    get prompt(): string;
    view(): Promise<string>;
    choose(input: string): Promise<PickerResult>;
    private githubView;
    private browseView;
    private validateTarget;
}
