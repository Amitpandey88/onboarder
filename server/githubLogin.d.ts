export declare const githubDeviceUrl = "https://github.com/login/device";
export declare const credentialDirectory: string;
export declare function credentialEnvironment(): NodeJS.ProcessEnv;
export declare function githubLogin(onCode: (code: string) => void, signal: AbortSignal): Promise<void>;
