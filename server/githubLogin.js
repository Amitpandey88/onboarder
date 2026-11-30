import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { isolatedEnvironment } from './security/environment.js';
import { runProcess } from '../cli/agent/process.js';
export const githubDeviceUrl = 'https://github.com/login/device';
export const credentialDirectory = path.parse(os.tmpdir()).root;
export function credentialEnvironment() {
    return isolatedEnvironment(process.env, ['GH_CONFIG_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']);
}
// gh owns device authorization and credential storage. Only the short user code
// crosses into the picker. Diagnostic output may contain account information.
let signingIn = false;
export async function githubLogin(onCode, signal) {
    signal.throwIfAborted();
    if (signingIn)
        throw new Error('A GitHub sign-in is already in progress.');
    signingIn = true;
    const env = { ...credentialEnvironment(), NO_COLOR: '1', GH_PROMPT_DISABLED: '1' };
    const options = { cwd: credentialDirectory, env };
    try {
        const status = await runProcess('gh', ['auth', 'status', '--hostname', 'github.com', '--active'], { ...options, timeoutMs: 10000, signal })
            .catch(() => null);
        signal.throwIfAborted();
        if (status?.code !== 0)
            await authorize(options, onCode, signal);
        // Private clones in all three clients use Git's HTTPS credential helper.
        const setup = await runProcess('gh', ['auth', 'setup-git', '--hostname', 'github.com'], { ...options, timeoutMs: 10000, signal })
            .catch(() => null);
        if (setup?.code !== 0)
            throw new Error('Signed in. Run gh auth setup-git --hostname github.com to connect Git, then retry.');
    }
    finally {
        signingIn = false;
    }
}
function authorize(options, onCode, signal) {
    return new Promise((resolve, reject) => {
        const child = spawn('gh', ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https'], {
            ...options, stdio: ['ignore', 'ignore', 'pipe'],
        });
        let buffer = '';
        let displayed = false;
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', chunk => {
            if (displayed)
                return;
            buffer = (buffer + chunk).slice(-4096);
            const code = /one-time code(?:\s*:\s*|\s*\()([A-Z0-9]{4}-[A-Z0-9]{4})\b/i.exec(buffer)?.[1];
            if (code) {
                displayed = true;
                onCode(code);
            }
        });
        const stop = () => { child.kill('SIGKILL'); };
        const timer = setTimeout(stop, 15 * 60_000);
        signal.addEventListener('abort', stop, { once: true });
        child.once('error', (err) => reject(new Error(err.code === 'ENOENT'
            ? 'Install GitHub CLI (gh) from cli.github.com, then try signing in again.'
            : 'Could not start GitHub CLI. Check that gh is available on this machine.')));
        child.once('close', code => {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            if (code === 0 && !signal.aborted)
                resolve();
            else
                reject(new Error('GitHub sign-in did not finish. Start again to get a new code.'));
        });
    });
}
//# sourceMappingURL=githubLogin.js.map