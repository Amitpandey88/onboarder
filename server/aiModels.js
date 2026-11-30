import { AI_PROVIDERS, aiEndpoint, isAzureEndpoint } from '../shared/aiProviders.js';
import { sendError, sendJSON } from './http.js';
const BYTE_LIMIT = 2 * 1024 * 1024;
async function readCatalog(response) {
    const reader = response.body?.getReader();
    if (!reader)
        throw new Error('No model catalog returned.');
    let size = 0, text = '';
    const decoder = new TextDecoder();
    try {
        if (Number(response.headers.get('content-length')) > BYTE_LIMIT)
            throw new Error('Model catalog too large.');
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > BYTE_LIMIT)
                throw new Error('Model catalog too large.');
            text += decoder.decode(value, { stream: true });
        }
        return JSON.parse(text + decoder.decode());
    }
    finally {
        await reader.cancel().catch(() => { });
    }
}
export async function handleAiModels(res, body, allowLocal, fetchImpl = fetch) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
        return sendError(res, 400, 'Choose an AI provider.');
    const { provider, baseUrl, apiKey = '' } = body;
    const preset = AI_PROVIDERS.find(item => item.id === provider);
    if (!preset && provider !== 'custom')
        return sendError(res, 400, 'Choose an AI provider.');
    if ((!preset || 'local' in preset) && !allowLocal) {
        return sendError(res, 403, 'Open Onboarder on the server machine to fetch models from a custom or local endpoint.');
    }
    if (typeof apiKey !== 'string' || apiKey.length > 4096 || !/^[!-~]*$/.test(apiKey))
        return sendError(res, 400, 'Enter a valid API key.');
    if (preset && !('local' in preset) && !apiKey)
        return sendError(res, 400, 'Enter this provider’s API key, then fetch models.');
    let url;
    try {
        url = aiEndpoint(preset?.baseUrl ?? baseUrl, 'models');
    }
    catch {
        return sendError(res, 400, 'Enter an HTTP(S) endpoint without URL credentials or fragments.');
    }
    const headers = { accept: 'application/json' };
    if (provider === 'anthropic') {
        headers['x-api-key'] = apiKey;
        headers['anthropic-version'] = '2023-06-01';
        url.searchParams.set('limit', '100');
    }
    else if (provider === 'gemini') {
        headers['x-goog-api-key'] = apiKey;
        url.searchParams.set('pageSize', '100');
    }
    else if (apiKey) {
        if (isAzureEndpoint(url.hostname))
            headers['api-key'] = apiKey;
        else
            headers.authorization = 'Bearer ' + apiKey;
    }
    const controller = new AbortController();
    const close = () => controller.abort();
    res.once('close', close);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    const models = new Set(), cursors = new Set();
    let partial = false;
    try {
        for (let page = 0; page < 8; page++) {
            const response = await fetchImpl(url.href, { method: 'GET', headers, redirect: 'error', signal });
            if (!response.ok) {
                await response.body?.cancel().catch(() => { });
                return sendError(res, 502, response.status === 401 || response.status === 403
                    ? 'The provider rejected the API key. Check its permissions and try again.'
                    : 'The provider could not list models (HTTP ' + response.status + '). You can enter a model ID manually.');
            }
            const data = await readCatalog(response);
            const rows = provider === 'gemini' ? data?.models : data?.data;
            if (!Array.isArray(rows))
                return sendError(res, 502, 'This endpoint did not return a model list. Enter a model ID manually.');
            for (const row of rows) {
                if (provider === 'gemini' && !row?.supportedGenerationMethods?.includes('generateContent'))
                    continue;
                const id = provider === 'gemini' ? row?.name?.replace(/^models\//, '') : row?.id;
                if (typeof id === 'string' && /^[\x21-\x7e]{1,200}$/.test(id) && (!apiKey || !id.includes(apiKey)))
                    models.add(id);
                if (models.size >= 2500) {
                    partial = true;
                    break;
                }
            }
            const cursor = provider === 'anthropic' && data.has_more ? data.last_id : provider === 'gemini' ? data.nextPageToken : '';
            if (typeof cursor !== 'string' || !cursor || partial)
                break;
            if (cursor.length > 2048 || cursors.has(cursor) || page === 7) {
                partial = true;
                break;
            }
            cursors.add(cursor);
            url.searchParams.set(provider === 'gemini' ? 'pageToken' : 'after_id', cursor);
        }
        return sendJSON(res, 200, { models: [...models].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), partial }, { 'cache-control': 'no-store' });
    }
    catch {
        if (!res.destroyed)
            return sendError(res, 502, 'Could not fetch models. Check the endpoint and API key, or enter a model ID manually.');
    }
    finally {
        res.off('close', close);
    }
}
//# sourceMappingURL=aiModels.js.map