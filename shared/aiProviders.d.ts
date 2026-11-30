export declare const AI_PROVIDERS: readonly [{
    readonly id: 'openai-api';
    readonly label: 'OpenAI';
    readonly baseUrl: 'https://api.openai.com/v1';
}, {
    readonly id: 'anthropic';
    readonly label: 'Anthropic · Claude';
    readonly baseUrl: 'https://api.anthropic.com/v1';
}, {
    readonly id: 'gemini';
    readonly label: 'Google AI Studio · Gemini';
    readonly baseUrl: 'https://generativelanguage.googleapis.com/v1beta';
}, {
    readonly id: 'openrouter';
    readonly label: 'OpenRouter';
    readonly baseUrl: 'https://openrouter.ai/api/v1';
}, {
    readonly id: 'deepseek';
    readonly label: 'DeepSeek';
    readonly baseUrl: 'https://api.deepseek.com/v1';
}, {
    readonly id: 'xai';
    readonly label: 'xAI · Grok';
    readonly baseUrl: 'https://api.x.ai/v1';
}, {
    readonly id: 'groq';
    readonly label: 'Groq';
    readonly baseUrl: 'https://api.groq.com/openai/v1';
}, {
    readonly id: 'mistral';
    readonly label: 'Mistral AI';
    readonly baseUrl: 'https://api.mistral.ai/v1';
}, {
    readonly id: 'alibaba';
    readonly label: 'Alibaba Cloud · Qwen';
    readonly baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
}, {
    readonly id: 'kimi-coding';
    readonly label: 'Kimi / Moonshot';
    readonly baseUrl: 'https://api.moonshot.ai/v1';
}, {
    readonly id: 'zai';
    readonly label: 'Z.AI · GLM';
    readonly baseUrl: 'https://api.z.ai/api/paas/v4';
}, {
    readonly id: 'nvidia';
    readonly label: 'NVIDIA NIM';
    readonly baseUrl: 'https://integrate.api.nvidia.com/v1';
}, {
    readonly id: 'fireworks';
    readonly label: 'Fireworks AI';
    readonly baseUrl: 'https://api.fireworks.ai/inference/v1';
}, {
    readonly id: 'deepinfra';
    readonly label: 'DeepInfra';
    readonly baseUrl: 'https://api.deepinfra.com/v1/openai';
}, {
    readonly id: 'huggingface';
    readonly label: 'Hugging Face';
    readonly baseUrl: 'https://router.huggingface.co/v1';
}, {
    readonly id: 'ai-gateway';
    readonly label: 'Vercel AI Gateway';
    readonly baseUrl: 'https://ai-gateway.vercel.sh/v1';
}, {
    readonly id: 'ollama-cloud';
    readonly label: 'Ollama Cloud';
    readonly baseUrl: 'https://ollama.com/v1';
}, {
    readonly id: 'ollama';
    readonly label: 'Ollama · local';
    readonly baseUrl: 'http://127.0.0.1:11434/v1';
    readonly local: true;
}, {
    readonly id: 'lmstudio';
    readonly label: 'LM Studio · local';
    readonly baseUrl: 'http://127.0.0.1:1234/v1';
    readonly local: true;
}];
export declare function providerForEndpoint(value: string): {
    readonly id: 'openai-api';
    readonly label: 'OpenAI';
    readonly baseUrl: 'https://api.openai.com/v1';
} | {
    readonly id: 'anthropic';
    readonly label: 'Anthropic · Claude';
    readonly baseUrl: 'https://api.anthropic.com/v1';
} | {
    readonly id: 'gemini';
    readonly label: 'Google AI Studio · Gemini';
    readonly baseUrl: 'https://generativelanguage.googleapis.com/v1beta';
} | {
    readonly id: 'openrouter';
    readonly label: 'OpenRouter';
    readonly baseUrl: 'https://openrouter.ai/api/v1';
} | {
    readonly id: 'deepseek';
    readonly label: 'DeepSeek';
    readonly baseUrl: 'https://api.deepseek.com/v1';
} | {
    readonly id: 'xai';
    readonly label: 'xAI · Grok';
    readonly baseUrl: 'https://api.x.ai/v1';
} | {
    readonly id: 'groq';
    readonly label: 'Groq';
    readonly baseUrl: 'https://api.groq.com/openai/v1';
} | {
    readonly id: 'mistral';
    readonly label: 'Mistral AI';
    readonly baseUrl: 'https://api.mistral.ai/v1';
} | {
    readonly id: 'alibaba';
    readonly label: 'Alibaba Cloud · Qwen';
    readonly baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
} | {
    readonly id: 'kimi-coding';
    readonly label: 'Kimi / Moonshot';
    readonly baseUrl: 'https://api.moonshot.ai/v1';
} | {
    readonly id: 'zai';
    readonly label: 'Z.AI · GLM';
    readonly baseUrl: 'https://api.z.ai/api/paas/v4';
} | {
    readonly id: 'nvidia';
    readonly label: 'NVIDIA NIM';
    readonly baseUrl: 'https://integrate.api.nvidia.com/v1';
} | {
    readonly id: 'fireworks';
    readonly label: 'Fireworks AI';
    readonly baseUrl: 'https://api.fireworks.ai/inference/v1';
} | {
    readonly id: 'deepinfra';
    readonly label: 'DeepInfra';
    readonly baseUrl: 'https://api.deepinfra.com/v1/openai';
} | {
    readonly id: 'huggingface';
    readonly label: 'Hugging Face';
    readonly baseUrl: 'https://router.huggingface.co/v1';
} | {
    readonly id: 'ai-gateway';
    readonly label: 'Vercel AI Gateway';
    readonly baseUrl: 'https://ai-gateway.vercel.sh/v1';
} | {
    readonly id: 'ollama-cloud';
    readonly label: 'Ollama Cloud';
    readonly baseUrl: 'https://ollama.com/v1';
} | {
    readonly id: 'ollama';
    readonly label: 'Ollama · local';
    readonly baseUrl: 'http://127.0.0.1:11434/v1';
    readonly local: true;
} | {
    readonly id: 'lmstudio';
    readonly label: 'LM Studio · local';
    readonly baseUrl: 'http://127.0.0.1:1234/v1';
    readonly local: true;
};
export declare function aiEndpoint(baseUrl: unknown, resource: string): URL;
export declare function isAzureEndpoint(hostname: string): boolean;
