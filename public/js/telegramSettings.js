export function initTelegramSettings(back) {
    const el = (id) => document.getElementById(id);
    const dialog = el('telegramSettingsDialog');
    const form = el('telegramSettingsForm');
    const token = form.elements.namedItem('token');
    const projects = form.elements.namedItem('projects');
    const github = form.elements.namedItem('github');
    const pair = el('telegramPair');
    const disconnect = el('telegramDisconnect');
    const status = el('telegramStatus');
    const pairing = el('telegramPairing');
    const link = el('telegramBotLink');
    const buttons = Array.from(form.querySelectorAll('button'));
    let timer;
    let openId = 0;
    let busy = false;
    async function request(action, data) {
        const response = await fetch('/api/telegram/' + action, {
            cache: 'no-store',
            ...(data === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }),
        });
        const body = await response.json();
        if (!response.ok)
            throw new Error(body.error || 'Telegram settings are unavailable.');
        return body;
    }
    function render(state, fields) {
        status.textContent = state.error || (!state.configured ? 'No bot connected.' : [
            '@' + state.username, state.running ? 'Gateway running' : 'Gateway stopped', state.paired ? 'Owner paired' : 'Pair your Telegram account',
        ].join(' · '));
        pair.hidden = !state.running;
        pair.textContent = state.paired ? 'Pair a different account' : 'Get pairing code';
        disconnect.hidden = !state.configured;
        pairing.hidden = !state.code;
        if (state.code) {
            link.href = 'https://t.me/' + state.username;
            el('telegramPairCommand').textContent = '/pair ' + state.code;
        }
        else {
            el('telegramPairCommand').textContent = '';
            link.removeAttribute('href');
        }
        if (fields) {
            token.value = '';
            token.placeholder = state.configured ? 'Leave blank to keep the saved token' : 'Paste your BotFather token';
            projects.value = Object.entries(state.projects).map(([name, target]) => name + ' = ' + target).join('\n');
            github.checked = state.github;
        }
    }
    async function transact(action, data, fields) {
        const id = openId;
        busy = true;
        buttons.forEach(button => { button.disabled = true; });
        try {
            const state = await request(action, data);
            if (id === openId)
                render(state, fields);
        }
        catch (error) {
            if (id === openId)
                status.textContent = error instanceof Error ? error.message : 'Telegram settings are unavailable.';
        }
        finally {
            busy = false;
            buttons.forEach(button => { button.disabled = false; });
        }
    }
    form.onsubmit = event => {
        event.preventDefault();
        const aliases = Object.create(null);
        for (const line of projects.value.split('\n').filter(line => line.trim())) {
            const match = /^\s*([\w-]{1,50})\s*=\s*(\S.*?)\s*$/.exec(line);
            if (!match || Object.hasOwn(aliases, match[1])) {
                status.textContent = 'Use a unique alias = path on each line.';
                return;
            }
            aliases[match[1]] = match[2];
        }
        const secret = token.value;
        token.value = '';
        void transact('settings', { token: secret, projects: aliases, github: github.checked }, true);
    };
    pair.onclick = () => { void transact('pair', {}, false); };
    disconnect.onclick = () => { void transact('disconnect', {}, true); };
    el('telegramSettingsOpen').onclick = () => {
        el('uiSettingsDialog').close();
        dialog.showModal();
        const id = ++openId;
        status.textContent = 'Loading Telegram settings…';
        void transact('settings', undefined, true);
        timer = setInterval(async () => {
            if (!busy && !pairing.hidden) {
                try {
                    const state = await request('settings');
                    if (id === openId && !busy)
                        render(state, false);
                }
                catch { /* Preserve the visible pairing code on a brief outage. */ }
            }
        }, 2500);
    };
    el('telegramSettingsClose').onclick = () => dialog.close();
    dialog.onclose = () => { ++openId; clearInterval(timer); token.value = ''; pairing.hidden = true; back(); };
}
//# sourceMappingURL=telegramSettings.js.map