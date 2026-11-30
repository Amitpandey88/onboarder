import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { TelegramGateway } from '../server/telegramGateway.js';
import { CONFIG, createServer } from '../server/index.js';

test('owner settings pair a bot, send docs and a dependency image, then remove the token', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'telegram-gateway-'));
  const project = path.join(root, 'repo');
  const credentialFile = path.join(root, 'settings.telegram.json');
  await mkdir(path.join(project, 'ui'), { recursive: true });
  await mkdir(path.join(project, 'core'));
  await writeFile(path.join(project, 'core/value.js'), 'export const value = 1;');
  await writeFile(path.join(project, 'ui/main.js'), 'import { value } from "../core/value.js";\nconsole.log(value);');
  await writeFile(path.join(project, 'README.md'), '# Example documentation\n\nRun the app.');
  const events = [], updates = [];
  let updateId = 0;
  const token = '12345678:' + 'fixture'.repeat(5);
  const gateway = new TelegramGateway(credentialFile, async (credential, method, body, signal) => {
    assert.equal(credential, token);
    if (method === 'getMe') return { username: 'fixture_bot', is_bot: true };
    if (method === 'getWebhookInfo') return { url: '' };
    if (method === 'getUpdates') {
      await delay(10, undefined, { signal });
      return updates.splice(0);
    }
    events.push({ method, body });
    return {};
  });
  const server = createServer({ ...CONFIG, telegram: gateway });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await gateway.stop();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/telegram/';
  const post = (route, data, headers = {}) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) });
  assert.equal((await post('settings', { token }, { origin: 'https://wrong.example' })).status, 403);
  const connected = await post('settings', { token, projects: { demo: project } });
  assert.equal(connected.status, 200);
  assert.equal(connected.headers.get('cache-control'), 'no-store');
  const state = await connected.json();
  assert.equal(state.username, 'fixture_bot');
  assert.ok(!JSON.stringify(state).includes(token));
  if (process.platform !== 'win32') assert.equal((await stat(credentialFile)).mode & 0o777, 0o600);
  const pairing = await (await post('pair', {})).json();
  assert.match(pairing.code, /^\d{8}$/);
  const chat = (id, type = 'private') => ({ id, type });
  const message = (id, text, type) => updates.push({ update_id: ++updateId, message: { chat: chat(id, type), from: { id }, text } });
  const click = (id, data) => updates.push({ update_id: ++updateId, callback_query: { id: 'callback', from: { id }, message: { chat: chat(id) }, data } });
  async function event(method, match = () => true) {
    for (let i = 0; i < 300; i++) {
      const found = events.find(row => row.method === method && match(row.body));
      if (found) return found.body;
      await delay(15);
    }
    assert.fail('Missing ' + method + ' event');
  }
  function key(body, label) {
    return body.reply_markup.inline_keyboard.flat().find(button => button.text === label).callback_data;
  }
  message(55, '/pair ' + pairing.code, 'group');
  message(42, '/pair ' + pairing.code);
  const home = await event('sendMessage', body => body.chat_id === 42);
  assert.match(home.text, /Choose a repository/);
  const settings = await (await fetch(url + 'settings')).json();
  assert.equal(settings.paired, true);
  assert.equal(settings.code, undefined);
  click(55, key(home, 'Saved projects'));
  click(42, key(home, 'Saved projects'));
  const projects = await event('sendMessage', body => body.text === 'Saved projects');
  assert.equal(events.filter(row => row.method === 'answerCallbackQuery').length, 1);
  click(42, key(projects, 'demo'));
  const opened = await event('sendMessage', body => body.text.startsWith('demo\n'));
  click(42, key(opened, 'Read docs'));
  assert.match((await event('sendMessage', body => body.text.startsWith('README'))).text, /Example documentation/);
  click(42, key(opened, 'Dependency graph'));
  const graph = await event('sendPhoto');
  assert.equal(graph.get('photo').type, 'image/png');
  const png = new Uint8Array(await graph.get('photo').arrayBuffer());
  assert.deepEqual([...png.slice(0, 8)], [137,80,78,71,13,10,26,10]);
  assert.match(graph.get('caption'), /core/);
  await gateway.stop();
  await gateway.start();
  assert.equal(gateway.status().paired, true);
  assert.equal(gateway.status().running, true);
  const disconnected = await (await post('disconnect', {})).json();
  assert.equal(disconnected.running, false);
  await assert.rejects(readFile(credentialFile), { code: 'ENOENT' });
});

test('GitHub account browsing displays descriptions, paginates, and grants no access to other senders', {
  skip: process.platform === 'win32',
}, async t => {
  const { telegramWorkspace } = await import('../server/telegramWorkspace.js');
  const root = await mkdtemp(path.join(os.tmpdir(), 'telegram-github-'));
  const previousPath = process.env.PATH;
  t.after(async () => { process.env.PATH = previousPath; await rm(root, { recursive: true, force: true }); });
  await writeFile(path.join(root, 'git'), '#!/bin/sh\nprintf "password=fixture\\n"\n', { mode: 0o700 });
  process.env.PATH = root + path.delimiter + previousPath;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(options.headers.authorization, 'Bearer fixture');
    return url.endsWith('/user') ? Response.json({ login: 'owner' }) :
      Response.json(Array.from({ length: 9 }, (_, i) => ({
        full_name: 'owner/repo-' + i, private: i === 6, description: 'Project description ' + i,
      })));
  });
  const messages = [];
  const access = { owner: 101, github: true, projects: {} };
  const update = telegramWorkspace(() => access, () => Promise.resolve(false), async (method, body) => {
    if (method === 'sendMessage') messages.push(body);
  });
  const signal = new AbortController().signal;
  const chat = id => ({ id, type: 'private' });
  const message = id => update({ update_id: 1, message: { chat: chat(id), from: { id }, text: '/github' } }, signal);
  await message(102);
  assert.equal(calls, 0);
  await message(101);
  assert.match(messages[0].text, /Project description 0/);
  const next = messages[0].reply_markup.inline_keyboard.flat().find(button => button.text === 'Next ›');
  await update({ update_id: 2, callback_query: { id: 'button', from: { id: 101 }, message: { chat: chat(101) }, data: next.callback_data } }, signal);
  assert.match(messages[1].text, /owner\/repo-6 · Private\nProject description 6/);
  access.github = false;
  await message(101);
  assert.doesNotMatch(messages.at(-1).text, /owner\/repo/);
});
