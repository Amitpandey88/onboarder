export function initGithubAccountPicker(select) {
    const trigger = document.querySelector('#githubAccountPicker');
    const dialog = document.querySelector('#githubAccountDialog');
    const filter = dialog.querySelector('[data-filter]');
    const status = dialog.querySelector('[data-status]');
    const results = dialog.querySelector('[data-results]');
    const login = dialog.querySelector('[data-login]');
    const retry = dialog.querySelector('[data-retry]');
    const device = dialog.querySelector('[data-device]');
    let controller;
    const repos = new Map();
    let account = '', nextPage = 1, loading = false, notice = '';
    function render() {
        const query = filter.value.trim().toLowerCase();
        const matches = [...repos.values()].filter(repo => (repo.name + ' ' + repo.description).toLowerCase().includes(query));
        const rows = document.createDocumentFragment();
        for (const repo of matches) {
            const button = document.createElement('button');
            button.type = 'button';
            const name = document.createElement('strong'), visibility = document.createElement('small'), description = document.createElement('span');
            name.textContent = repo.name;
            visibility.textContent = repo.private ? 'Private' : 'Public';
            description.textContent = repo.description || 'No description';
            button.append(name, visibility, description);
            button.onclick = () => { dialog.close(); select(repo.url); };
            rows.append(button);
        }
        const focused = results.contains(document.activeElement) ? document.activeElement?.querySelector('strong')?.textContent : '';
        results.replaceChildren(rows);
        if (focused)
            Array.from(results.querySelectorAll('button')).find(row => row.querySelector('strong')?.textContent === focused)?.focus({ preventScroll: true });
        const count = matches.length ? matches.length + (matches.length === 1 ? ' repository' : ' repositories')
            : query ? 'No matching repositories' : 'No repositories';
        status.textContent = notice || [account, (loading && !repos.size) ? '' : count, loading ? 'Loading…' : ''].filter(Boolean).join(' · ');
    }
    async function load(signal) {
        loading = true;
        notice = '';
        login.hidden = retry.hidden = device.hidden = true;
        render();
        try {
            for (;;) {
                const response = await fetch('/api/github/account/repos?page=' + nextPage, { signal });
                const data = await response.json();
                if (signal.aborted)
                    return;
                if (!response.ok) {
                    if (data.signInRequired) {
                        repos.clear();
                        account = '';
                        nextPage = 1;
                        login.hidden = false;
                    }
                    throw new Error(data.error || 'Could not load repositories.');
                }
                if (account && data.login !== account) {
                    repos.clear();
                    account = '';
                    nextPage = 1;
                    continue;
                }
                account = data.login;
                for (const repo of data.repos)
                    repos.set(repo.name, repo);
                if (!data.more)
                    break;
                nextPage++;
                render();
            }
        }
        catch (error) {
            if (signal.aborted)
                return;
            notice = error.message;
            retry.hidden = !login.hidden;
        }
        finally {
            if (!signal.aborted) {
                loading = false;
                render();
            }
        }
    }
    async function signIn(signal) {
        login.hidden = retry.hidden = true;
        status.textContent = notice = 'Starting GitHub sign-in…';
        try {
            const response = await fetch('/api/github/account/login', { method: 'POST', signal });
            if (!response.ok)
                throw new Error((await response.json()).error || 'Could not start sign-in.');
            const reader = response.body.pipeThrough(new window.TextDecoderStream()).getReader();
            let buffer = '';
            for (;;) {
                const { done, value } = await reader.read();
                if (signal.aborted || done)
                    break;
                buffer += value;
                let newline;
                while ((newline = buffer.indexOf('\n')) >= 0) {
                    const event = JSON.parse(buffer.slice(0, newline));
                    buffer = buffer.slice(newline + 1);
                    if (event.error)
                        throw new Error(event.error);
                    if (event.connected) {
                        await load(signal);
                        return;
                    }
                    if (event.code) {
                        status.textContent = notice = 'Enter this one-time code on GitHub: ' + event.code;
                        device.hidden = false;
                        device.focus();
                    }
                }
            }
            throw new Error('Sign-in was interrupted. Try again.');
        }
        catch (error) {
            if (signal.aborted)
                return;
            status.textContent = notice = error.message;
            login.hidden = false;
            device.hidden = true;
        }
    }
    trigger.onclick = () => {
        controller?.abort();
        controller = new AbortController();
        repos.clear();
        account = '';
        nextPage = 1;
        filter.value = '';
        dialog.showModal();
        void load(controller.signal);
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { if (!dialog.open)
        controller.abort(); });
    filter.oninput = render;
    retry.onclick = () => { void load(controller.signal); };
    login.onclick = () => { void signIn(controller.signal); };
}
//# sourceMappingURL=githubAccountPicker.js.map