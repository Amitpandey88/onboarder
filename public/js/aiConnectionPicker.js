import { AI_PROVIDERS, aiEndpoint, providerForEndpoint } from '/shared/aiProviders.js';
export function initAIConnectionPicker(onChange) {
    const el = (id) => document.getElementById(id);
    const provider = el('setProvider');
    const endpoint = el('setBaseUrl');
    const key = el('setApiKey');
    const model = el('setModel');
    const choice = el('setModelChoice');
    const fetchButton = el('fetchAiModels');
    const manualButton = el('manualAiModel');
    const status = el('aiModelStatus');
    provider.add(new window.Option('Choose a provider…', '', true, true));
    for (const preset of AI_PROVIDERS)
        provider.add(new window.Option(preset.label, preset.id));
    provider.add(new window.Option('Custom OpenAI-compatible provider', 'custom'));
    let active;
    let manual = false;
    const preset = () => AI_PROVIDERS.find(item => item.id === provider.value);
    const baseUrl = () => preset()?.baseUrl || (provider.value === 'custom' ? endpoint.value.trim().replace(/\/+$/, '') : '');
    function showStatus(message, error = false) {
        status.textContent = message;
        status.hidden = !message;
        status.className = error ? 'drawer-status err' : 'drawer-status';
    }
    function syncFields() {
        const current = preset();
        const selected = Boolean(provider.value);
        el('customEndpointField').hidden = provider.value !== 'custom';
        el('aiProviderEndpoint').hidden = !current;
        el('aiProviderEndpoint').textContent = current?.baseUrl || '';
        el('aiKeyLabel').textContent = !current || 'local' in current ? 'API key (if required)' : 'API key';
        key.closest('label').hidden = !selected;
        el('aiManualModelField').hidden = !selected || !manual;
        el('aiModelChoiceField').hidden = !selected || manual || choice.options.length < 2;
        fetchButton.parentElement.hidden = !selected;
        fetchButton.disabled = Boolean(active) || !selected;
        manualButton.disabled = manual;
    }
    function stop() {
        active?.abort();
        active = undefined;
        fetchButton.disabled = !provider.value;
    }
    function resetModel() {
        stop();
        showStatus('');
        choice.replaceChildren();
        model.value = '';
        manual = false;
    }
    function read() {
        return { apiProvider: provider.value, baseUrl: baseUrl(), apiKey: key.value.trim(), model: (manual ? model.value : choice.value).trim() };
    }
    function validate() {
        const settings = read();
        if (!settings.apiProvider)
            return 'Choose an AI provider.';
        try {
            aiEndpoint(settings.baseUrl, 'models');
        }
        catch {
            return 'Enter a valid endpoint URL.';
        }
        const current = preset();
        if (current && !('local' in current) && !settings.apiKey)
            return 'Enter the provider’s API key.';
        return settings.model ? '' : 'Fetch models and choose one, or enter a model ID manually.';
    }
    provider.onchange = () => {
        key.value = '';
        el('rememberKey').checked = false;
        resetModel();
        syncFields();
        onChange();
    };
    endpoint.oninput = () => { resetModel(); syncFields(); onChange(); };
    key.oninput = () => {
        stop();
        showStatus('');
        const selected = choice.value;
        choice.replaceChildren();
        if (selected)
            keepModel(selected);
        syncFields();
        onChange();
    };
    model.oninput = choice.onchange = onChange;
    manualButton.onclick = () => {
        stop();
        model.value = choice.value;
        manual = true;
        showStatus('');
        syncFields();
        onChange();
        model.focus();
    };
    fetchButton.onclick = async () => {
        const settings = read();
        const current = preset();
        if (current && !('local' in current) && !settings.apiKey) {
            showStatus('Enter the provider’s API key.', true);
            return;
        }
        try {
            aiEndpoint(settings.baseUrl, 'models');
        }
        catch {
            showStatus('Enter a valid endpoint URL.', true);
            return;
        }
        const controller = active = new AbortController();
        showStatus('Fetching models…');
        syncFields();
        try {
            const response = await fetch('/api/ai/models', { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ provider: settings.apiProvider, baseUrl: settings.baseUrl, apiKey: settings.apiKey }) });
            const result = await response.json();
            if (controller.signal.aborted)
                return;
            if (!response.ok)
                throw new Error(result.error || 'Could not fetch models.');
            if (!result.models?.length)
                throw new Error('No selectable models were returned. Enter a model ID manually.');
            choice.replaceChildren(new window.Option('Select a model…', ''), ...result.models.map((id) => new window.Option(id, id)));
            choice.value = result.models.includes(settings.model) ? settings.model : '';
            manual = false;
            showStatus(result.partial ? 'Showing the first ' + result.models.length + ' models returned.' :
                result.models.length + (result.models.length === 1 ? ' model available.' : ' models available.'));
            syncFields();
            choice.focus();
        }
        catch (err) {
            if (!controller.signal.aborted)
                showStatus(err instanceof Error ? err.message : 'Could not fetch models.', true);
        }
        finally {
            if (active === controller) {
                active = undefined;
                syncFields();
                onChange();
            }
        }
    };
    function keepModel(id) {
        choice.add(new window.Option('Select a model…', ''));
        choice.add(new window.Option(id, id, false, true));
    }
    return {
        stop, read, validate,
        open(settings) {
            resetModel();
            const current = providerForEndpoint(settings.baseUrl);
            provider.value = settings.apiProvider || current?.id || (settings.baseUrl ? 'custom' : '');
            if (!provider.value && settings.baseUrl)
                provider.value = current?.id || 'custom';
            endpoint.value = provider.value === 'custom' ? settings.baseUrl : '';
            key.value = settings.apiKey;
            if (settings.model)
                keepModel(settings.model);
            syncFields();
        },
    };
}
//# sourceMappingURL=aiConnectionPicker.js.map