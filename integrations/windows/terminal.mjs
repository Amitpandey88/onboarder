// Adapt the bundled Rust ConPTY worker to the shared terminal lifecycle.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export async function spawnWindowsTerminal(resources, root, input) {
  const worker = spawn(path.join(resources, 'terminal.exe'), [input.kind, String(input.cols), String(input.rows)], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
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
    kill: () => worker.kill(),
    write(data) {
      const bytes = Buffer.from(data);
      const header = Buffer.alloc(5); header[0] = 1; header.writeUInt32LE(bytes.length, 1);
      worker.stdin.write(Buffer.concat([header, bytes]));
    },
    resize(cols, rows) {
      const header = Buffer.alloc(5); header[0] = 2; header.writeUInt16LE(cols, 1); header.writeUInt16LE(rows, 3);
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
