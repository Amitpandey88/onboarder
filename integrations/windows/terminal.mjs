// Adapt the bundled Rust ConPTY worker to the shared terminal lifecycle.
import { execFile as execFileCb, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { promisify } from 'node:util';

const execFile = promisify(execFileCb);

export async function listWindowsProfiles(resources, env = process.env) {
  const worker = path.join(resources, 'terminal.exe');
  try {
    const { stdout } = await execFile(worker, ['--list-profiles'], {
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 256 * 1024,
      env,
    });
    const parsed = JSON.parse(stdout);
    if (parsed && Array.isArray(parsed.profiles)) return parsed;
  } catch {}
  return {
    windowsTerminal: null,
    profiles: [
      { id: 'powershell', label: 'PowerShell', badge: 'PS', available: true },
      { id: 'cmd', label: 'Command Prompt', badge: 'CMD', available: true },
      { id: 'bash', label: 'Git Bash', badge: 'Bash', available: true },
    ],
  };
}

export async function openExternalWindowsTerminal(resources, root) {
  const catalog = await listWindowsProfiles(resources);
  if (catalog.windowsTerminal && /\\wt\.exe$/i.test(catalog.windowsTerminal)) {
    const exists = await fs.stat(catalog.windowsTerminal).then(s => s.isFile(), () => false);
    if (exists) {
      const child = spawn(catalog.windowsTerminal, ['-d', root], {
        cwd: root,
        windowsHide: false,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { launched: 'wt' };
    }
  }
  const powershell = catalog.profiles?.find(p => (p.id === 'powershell' || p.id === 'pwsh') && p.available && p.path);
  const exe = powershell?.path || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  const child = spawn(exe, ['-NoExit', '-NoLogo'], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return { launched: 'powershell' };
}

export async function spawnWindowsTerminal(resources, root, input) {
  const worker = spawn(path.join(resources, 'terminal.exe'), [input.kind, String(input.cols), String(input.rows)], {
    cwd: root,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  worker.stdout.pause();
  let exit, onExit;
  worker.once('close', code => { exit = { exitCode: code ?? 1 }; onExit?.(exit); });
  worker.stdin.on('error', () => {}); // Already-ended sessions report their exit through close.
  await new Promise((resolve, reject) => {
    let diagnostics = '';
    const timeout = setTimeout(() => { worker.kill(); reject(new Error('Terminal startup timed out.')); }, 10000);
    const done = callback => { clearTimeout(timeout); worker.removeListener('close', failed); callback(); };
    const failed = () => done(() => reject(new Error(diagnostics.trim() || 'The Windows terminal could not start.')));
    worker.once('error', error => done(() => reject(error)));
    worker.once('close', failed);
    worker.stderr.on('data', data => {
      diagnostics = (diagnostics + data.toString()).slice(-2048);
      if (/^READY\r?$/m.test(diagnostics)) done(resolve);
    });
  });
  return {
    kill: () => {
      try { worker.stdin.end(); } catch {}
      try { worker.kill(); } catch {}
    },
    write(data) {
      const bytes = Buffer.from(data);
      const header = Buffer.alloc(5);
      header[0] = 1;
      header.writeUInt32LE(bytes.length, 1);
      worker.stdin.write(Buffer.concat([header, bytes]));
    },
    resize(cols, rows) {
      const header = Buffer.alloc(5);
      header[0] = 2;
      header.writeUInt16LE(cols, 1);
      header.writeUInt16LE(rows, 3);
      worker.stdin.write(header);
    },
    onData(handler) {
      const decoder = new StringDecoder('utf8');
      worker.stdout.on('data', chunk => handler(decoder.write(chunk)));
      worker.stdout.on('end', () => { const end = decoder.end(); if (end) handler(end); });
      worker.stdout.resume();
    },
    onExit(handler) { onExit = handler; if (exit) handler(exit); },
  };
}
