interface ApiSettings {
    apiProvider: string;
    baseUrl: string;
    apiKey: string;
    model: string;
}
export declare function initAIConnectionPicker(onChange: () => void): {
    stop: () => void;
    read: () => ApiSettings;
    validate: () => "" | "Choose an AI provider." | "Enter a valid endpoint URL." | "Enter the provider’s API key." | "Fetch models and choose one, or enter a model ID manually.";
    open(settings: ApiSettings): void;
};
export {};
