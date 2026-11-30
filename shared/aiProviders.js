// Public preset endpoints, aligned with Hermes's API-key provider registry.
// Profiles that require OAuth or a deployment-specific endpoint use Hermes or Custom.
export const AI_PROVIDERS = [
    { id: 'openai-api', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
    { id: 'anthropic', label: 'Anthropic · Claude', baseUrl: 'https://api.anthropic.com/v1' },
    { id: 'gemini', label: 'Google AI Studio · Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
    { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
    { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
    { id: 'xai', label: 'xAI · Grok', baseUrl: 'https://api.x.ai/v1' },
    { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
    { id: 'mistral', label: 'Mistral AI', baseUrl: 'https://api.mistral.ai/v1' },
    { id: 'alibaba', label: 'Alibaba Cloud · Qwen', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' },
    { id: 'kimi-coding', label: 'Kimi / Moonshot', baseUrl: 'https://api.moonshot.ai/v1' },
    { id: 'zai', label: 'Z.AI · GLM', baseUrl: 'https://api.z.ai/api/paas/v4' },
    { id: 'nvidia', label: 'NVIDIA NIM', baseUrl: 'https://integrate.api.nvidia.com/v1' },
    { id: 'fireworks', label: 'Fireworks AI', baseUrl: 'https://api.fireworks.ai/inference/v1' },
    { id: 'deepinfra', label: 'DeepInfra', baseUrl: 'https://api.deepinfra.com/v1/openai' },
    { id: 'huggingface', label: 'Hugging Face', baseUrl: 'https://router.huggingface.co/v1' },
    { id: 'ai-gateway', label: 'Vercel AI Gateway', baseUrl: 'https://ai-gateway.vercel.sh/v1' },
    { id: 'ollama-cloud', label: 'Ollama Cloud', baseUrl: 'https://ollama.com/v1' },
    { id: 'ollama', label: 'Ollama · local', baseUrl: 'http://127.0.0.1:11434/v1', local: true },
    { id: 'lmstudio', label: 'LM Studio · local', baseUrl: 'http://127.0.0.1:1234/v1', local: true },
];
export function providerForEndpoint(value) {
    const base = value.trim().replace(/\/+$/, '');
    return AI_PROVIDERS.find(provider => provider.baseUrl === base || (provider.id === 'anthropic' && base === 'https://api.anthropic.com'));
}
export function aiEndpoint(baseUrl, resource) {
    if (typeof baseUrl !== 'string' || baseUrl.length > 2048)
        throw new Error('Enter a valid HTTP(S) endpoint.');
    const endpoint = new URL(baseUrl.trim());
    if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash) {
        throw new Error('Use an HTTP(S) endpoint without URL credentials or fragments.');
    }
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/' + resource;
    return endpoint;
}
export function isAzureEndpoint(hostname) {
    return /\.(?:openai\.azure\.com|cognitiveservices\.azure\.com)$/i.test(hostname);
}
//# sourceMappingURL=aiProviders.js.map