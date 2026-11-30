import { runProcess, terminalText } from '../cli/agent/process.js';
import { credentialDirectory, credentialEnvironment } from './githubLogin.js';
import { repositoryFromRemote } from '../cli/agent/github.js';
export class GithubSignInRequired extends Error {
    constructor() { super('Sign in to GitHub to browse your repositories.'); }
}
export async function localCredential() {
    // Resolve only the user's HTTPS helper, outside any repository's local config.
    const env = { ...credentialEnvironment(), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
    try {
        const result = await runProcess('git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
            cwd: credentialDirectory, env, input: 'protocol=https\nhost=github.com\n\n',
            timeoutMs: 8000, maxBytes: 32_768,
        });
        const credential = /^password=([^\r\n]+)/m.exec(result.stdout)?.[1];
        if (result.code === 0 && credential)
            return credential;
    }
    catch { /* Never forward a credential helper's diagnostic output. */ }
    throw new GithubSignInRequired();
}
export async function accountRepos(page = 1, credential = localCredential, fetchImpl = fetch) {
    if (!Number.isInteger(page) || page < 1 || page > 1000)
        throw new Error('Choose a repository page from 1 to 1000.');
    const token = await credential();
    const options = { headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json' },
        redirect: 'error', signal: AbortSignal.timeout(12000) };
    const get = async (route) => {
        const res = await fetchImpl('https://api.github.com' + route, options);
        if (res.status === 401)
            throw new GithubSignInRequired();
        if (!res.ok)
            throw new Error('GitHub account request returned HTTP ' + res.status + '. Check the local account’s repository access and API rate limit.');
        return res;
    };
    const [profile, list] = await Promise.all([get('/user'), get('/user/repos?sort=pushed&per_page=30&page=' + page)]);
    const { login } = await profile.json();
    const rows = await list.json();
    if (typeof login !== 'string' || !/^[A-Za-z0-9-]+$/.test(login) || !Array.isArray(rows) || rows.length > 30)
        throw new Error('Invalid GitHub account response.');
    const repos = rows.map((r) => {
        const url = 'https://github.com/' + r.full_name;
        if (repositoryFromRemote(url) !== r.full_name || typeof r.private !== 'boolean')
            throw new Error('Invalid GitHub repository identity.');
        const description = typeof r.description === 'string'
            ? terminalText(r.description).replace(/[\u0080-\u009f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 350) : '';
        return { name: r.full_name, url, private: r.private, description };
    });
    return { login, repos, page, more: /rel="next"/.test(list.headers.get('link') || '') };
}
//# sourceMappingURL=githubAccount.js.map