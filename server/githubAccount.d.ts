export declare class GithubSignInRequired extends Error {
    constructor();
}
export declare function localCredential(): Promise<string>;
export declare function accountRepos(page?: number, credential?: typeof localCredential, fetchImpl?: typeof fetch): Promise<{
    login: string;
    repos: {
        name: string;
        url: string;
        private: boolean;
        description: string;
    }[];
    page: number;
    more: boolean;
}>;
