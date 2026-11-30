import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { botConfig, pollTelegram, repositoryReply, respond } from '../cli/telegram.js';
import { TelegramMobile } from '../cli/telegramMobile.js';
import { digestSlot } from '../cli/telegramDigests.js';
import { telegramEvidence } from '../cli/telegramEvidence.js';

const token = '123456789:' + 't'.repeat(35);
const providerKey = 'test-model-credential-1198';
const signal = new AbortController().signal;
const sha = 'a'.repeat(40);
const git = (root, ...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

async function repository(t) {
  const root = await mkdtemp(join(tmpdir(), 'onboarder-mobile-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  await writeFile(join(root, 'auth.js'), 'export function authorize() { return true; } // ' + providerKey + '\n');
  await writeFile(join(root, '.env'), 'LOCAL_TEST_HIDDEN=abc123\n');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'Initial authentication function');
  return root;
}

function configuration(root, settings = {}) {
  return botConfig({
    ONBOARDER_TELEGRAM_TOKEN: token, ONBOARDER_TELEGRAM_USERS: '9,10',
    ONBOARDER_TELEGRAM_PROJECTS: JSON.stringify({ app: root, other: root }),
    ONBOARDER_TELEGRAM_ACCESS: '{"9":["app","other"],"10":["app"]}', ...settings,
  });
}

function message(user, text, id = 1, type = 'private') {
  return { update_id: id, message: { from: { id: user }, chat: { id: type === 'private' ? user : -50, type }, text } };
}

const codeFor = (reply, command) => {
  const found = reply.match(new RegExp(command + ' ([a-f0-9]{12})\\b'));
  assert.ok(found, 'preview contains the confirmation command');
  return found[1];
};

test('Telegram grants apply to existing repo commands and new private model actions', async t => {
  const root = await repository(t);
  assert.throws(() => configuration(root, { ONBOARDER_TELEGRAM_ACCESS: '' }), /for each user/);
  assert.throws(() => configuration(root, { ONBOARDER_TELEGRAM_ACCESS: '{"9":["unconfigured"],"10":[]}' }), /configured project aliases/);
  assert.throws(() => configuration(root, { ONBOARDER_TELEGRAM_AI_BASE_URL: 'http://provider.test/v1', ONBOARDER_TELEGRAM_AI_MODEL: 'fixture' }), /loopback/);
  const config = configuration(root);
  const mobile = new TelegramMobile(config.mobile, user => config.access.get(user) ?? new Map());
  assert.equal((await respond(message(10, '/repos'), config, signal)).text, 'app');
  assert.match((await respond(message(10, '/summary other'), config, signal)).text, /Choose an alias/);
  assert.match((await respond(message(10, '/ai other auth.js'), config, signal, repositoryReply, mobile)).text, /Choose a configured/);
  assert.equal(await respond(message(11, '/ai app auth.js'), config, signal, repositoryReply, mobile), undefined);
  assert.equal(await respond(message(9, '/ai app auth.js', 1, 'group'), config, signal, repositoryReply, mobile), undefined);
  assert.match((await respond(message(9, '/ai app auth.js'), config, signal, repositoryReply, mobile)).text, /model disabled[\s\S]+Commit [a-f0-9]{40}[\s\S]+auth\.js:1/);
});

test('Model preview binds exact redacted evidence to the sender, project and current commit', async t => {
  const root = await repository(t);
  const seen = [];
  let modelBehavior = 'cited';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://model.example.test/v1/chat/completions');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer ' + providerKey);
    const payload = JSON.parse(options.body);
    seen.push(JSON.parse(payload.messages[1].content));
    if (modelBehavior === 'down') return Response.json({}, { status: 503 });
    const sources = modelBehavior === 'cited' ? [1] : [999];
    return Response.json({ choices: [{ message: { content: JSON.stringify([{ text: 'The function returns true.', sources }]) } }] });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const config = configuration(root, {
    ONBOARDER_TELEGRAM_AI_BASE_URL: 'https://model.example.test/v1', ONBOARDER_TELEGRAM_AI_MODEL: 'fixture-model', ONBOARDER_TELEGRAM_AI_API_KEY: providerKey,
  });
  let clock = new Date('2026-11-29T03:30:00Z');
  const mobile = new TelegramMobile(config.mobile, user => config.access.get(user) ?? new Map(), () => clock);
  const command = (text, user = 9) => mobile.command(user, text, signal);
  await writeFile(join(root, 'auth.js'), '// UNCOMMITTED_PRIVATE_CONTENT\n');
  const preview = await command('/ai app How does auth.js work?');
  assert.match(preview, /fixture-model at https:\/\/model\.example\.test/);
  assert.match(preview, /authorize/);
  assert.doesNotMatch(preview, new RegExp([providerKey, 'UNCOMMITTED_PRIVATE_CONTENT', 'LOCAL_TEST_HIDDEN'].join('|')));
  assert.equal(seen.length, 0);
  const confirmation = '/ai-send ' + codeFor(preview, '/ai-send');
  assert.match(await command(confirmation, 10), /No matching/);
  assert.equal(seen.length, 0);
  assert.match(await command(confirmation), /The function returns true\. \[1\][\s\S]+\[1\] auth\.js:1/);
  assert.deepEqual(seen[0], JSON.parse(preview.split('\n\n')[1]));
  assert.match(await command(confirmation), /No matching/);
  assert.match(await command('/follow app What checks it?', 10), /Start a new/);
  assert.match(await command('/follow other What checks it?'), /Start a new/);
  const follow = await command('/follow app What checks it?');
  assert.match(follow, /"previousQuestion":"How does auth\.js work\?"/);
  modelBehavior = 'bad-citations';
  assert.match(await command('/ai-send ' + codeFor(follow, '/ai-send')), /Factual response[\s\S]+auth\.js/);
  modelBehavior = 'down';
  const outage = await command('/ai app auth.js');
  assert.match(await command('/ai-send ' + codeFor(outage, '/ai-send')), /model could not provide a cited answer/);
  const stale = await command('/ai app auth.js');
  git(root, 'commit', '-am', 'Advance checkout head');
  assert.match(await command('/ai-send ' + codeFor(stale, '/ai-send')), /repository revision changed/);
  assert.equal(seen.length, 3);
  const soon = await command('/ai app auth.js');
  const expired = '/ai-send ' + codeFor(soon, '/ai-send');
  clock = new Date(clock.getTime() + 11 * 60_000);
  assert.match(await command(expired), /No matching/);
  assert.equal(seen.length, 3);
  const revoked = await command('/ai app auth.js');
  config.access.get(9).delete('app');
  assert.match(await command('/ai-send ' + codeFor(revoked, '/ai-send')), /Choose a configured/);
  assert.equal(seen.length, 3);
});

test('GitHub mobile evidence walks an immutable tree and refuses special files', async t => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  const tree = 'b'.repeat(40), blob = 'c'.repeat(40);
  const source = 'export const authorize = true;\n';
  globalThis.fetch = async url => {
    const route = url.replace('https://api.github.com/repos/owner/project', '');
    calls.push(route);
    switch (route) {
      case '': return Response.json({ full_name: 'owner/project', default_branch: 'release/stable' });
      case '/commits?sha=release%2Fstable&per_page=1': return Response.json([{ sha }]);
      case '/git/trees/' + sha + '?recursive=1':
        return Response.json({ truncated: true, tree: [{ path: 'auth.js', type: 'blob' }, { path: 'credentials.js', type: 'blob' }] });
      case '/git/commits/' + sha: return Response.json({ tree: { sha: tree } });
      case '/git/trees/' + tree:
        return Response.json({ tree: [{ path: 'auth.js', type: 'blob', mode: '100644', sha: blob, size: Buffer.byteLength(source) }] });
      case '/git/blobs/' + blob: return Response.json({ encoding: 'base64', content: Buffer.from(source).toString('base64'), size: Buffer.byteLength(source) });
      default: assert.fail('Unexpected GitHub access: ' + route);
    }
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const evidence = await telegramEvidence('owner/project', 'auth.js and credentials.js', signal, []);
  assert.equal(evidence.revision, sha);
  assert.equal(evidence.partial, true);
  assert.deepEqual(evidence.excerpts.map(item => item.path), ['auth.js']);
  assert.ok(calls.includes('/git/commits/' + sha));
});

test('Daily digests require approval and deduplicate across worker restarts, ambiguity and re-subscription', async t => {
  const root = await repository(t);
  const state = join(root, 'private-state');
  const config = configuration(root, { ONBOARDER_TELEGRAM_DIGESTS: '1', ONBOARDER_TELEGRAM_STATE_DIR: state });
  let clock = new Date('2026-11-29T03:30:00Z');
  const factory = async () => {
    const worker = new TelegramMobile(config.mobile, user => config.access.get(user) ?? new Map(), () => clock);
    await worker.initialize();
    return worker;
  };
  const worker = await factory();
  const sent = [];
  const send = async (user, text) => { sent.push({ user, text }); };
  const command = (text, user = 9) => worker.command(user, text, signal);
  const preview = await command('/digest app 09:00 Asia/Kolkata');
  assert.match(preview, /Initial authentication function/);
  const confirm = '/subscribe ' + codeFor(preview, '/subscribe');
  await worker.deliver(send, signal);
  assert.equal(sent.length, 0);
  assert.match(await command(confirm, 10), /No matching/);
  assert.match(await command(confirm), /enabled/);
  const restarted = await factory();
  await Promise.all([worker.deliver(send, signal), restarted.deliver(send, signal)]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].user, 9);
  assert.match(sent[0].text, /app · 2026-11-29/);
  assert.match(await command('/digests', 10), /no active/);
  await command('/unsubscribe app');
  await restarted.deliver(send, signal);
  assert.equal(sent.length, 1);
  await command('/subscribe ' + codeFor(await command('/digest app 09:00 Asia/Kolkata'), '/subscribe'));
  await restarted.deliver(send, signal);
  assert.equal(sent.length, 1);
  clock = new Date('2026-11-30T04:00:00Z');
  const originalError = console.error;
  console.error = () => {};
  try { await restarted.deliver(async (user, text) => { await send(user, text); throw new Error('Reply status unknown'); }, signal); }
  finally { console.error = originalError; }
  await (await factory()).deliver(send, signal);
  assert.equal(sent.length, 2);
  config.access.delete(9);
  clock = new Date('2026-12-01T04:00:00Z');
  await restarted.deliver(send, signal);
  config.access.set(9, new Map([['app', root]]));
  await restarted.deliver(send, signal);
  assert.equal(sent.length, 2);
  assert.match(await command('/digests'), /no active/);
});

test('Daily local-time slots handle repeated and missing daylight-saving hours', () => {
  const autumn = { time: '01:30', zone: 'America/New_York' };
  assert.equal(digestSlot(autumn, new Date('2026-11-01T05:30:00Z')), '2026-11-01');
  assert.equal(digestSlot(autumn, new Date('2026-11-01T06:30:00Z')), '2026-11-01');
  const spring = { time: '02:30', zone: 'America/New_York' };
  assert.equal(digestSlot(spring, new Date('2026-03-08T06:59:00Z')), undefined);
  assert.equal(digestSlot(spring, new Date('2026-03-08T07:00:00Z')), '2026-03-08');
});

test('Normal polling sends an opted-in digest and applies unsubscribe before the delivery sweep', async t => {
  const root = await repository(t);
  const config = configuration(root, { ONBOARDER_TELEGRAM_DIGESTS: '1', ONBOARDER_TELEGRAM_STATE_DIR: join(root, 'state') });
  let clock = new Date('2026-11-29T00:00:00Z');
  const controller = new AbortController();
  const mobile = new TelegramMobile(config.mobile, user => config.access.get(user) ?? new Map(), () => clock);
  await mobile.initialize();
  const preview = await mobile.command(9, '/digest app 09:00 UTC', signal);
  const sent = [];
  let polls = 0;
  await pollTelegram(config, controller.signal, async (_token, method, body) => {
    if (method === 'sendMessage') { sent.push(body); return {}; }
    polls++;
    if (polls === 1) return [message(9, '/subscribe ' + codeFor(preview, '/subscribe'), 100)];
    if (polls === 2) { clock = new Date('2026-11-29T10:00:00Z'); return []; }
    if (polls === 3) { clock = new Date('2026-11-30T10:00:00Z'); return [message(9, '/unsubscribe app', 101)]; }
    controller.abort();
    return [];
  }, repositoryReply, mobile);
  assert.equal(sent.length, 3);
  assert.ok(sent.every(msg => msg.chat_id === 9 && msg.link_preview_options.is_disabled));
  assert.match(sent[1].text, /Daily digest · app · 2026-11-29/);
  assert.match(sent[2].text, /stopped/);
});
