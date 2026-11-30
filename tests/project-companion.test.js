import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt } from '../shared/buildPrompt.js';
import { reviewHandoff } from '../shared/review/handoff.js';
import { accountRepos, GithubSignInRequired } from '../server/githubAccount.js';
import { botConfig, pollTelegram, repositoryReply, respond } from '../cli/telegram.js';

const signal = new AbortController().signal;
const config = botConfig({ ONBOARDER_TELEGRAM_TOKEN: '12:' + 'x'.repeat(25), ONBOARDER_TELEGRAM_USERS: '9', ONBOARDER_TELEGRAM_PROJECTS: '{"app":"/tmp/example"}' });
const message = (id, chat, type = 'private') => ({ update_id: 20, message: { chat: { id: chat, type }, from: { id }, text: '/repos' } });

test('build prompt uses bounded scan facts and names the missing evidence', () => {
  const out = buildPrompt({ scan: { name: 'test', stats: { filesParsed: 1, truncated: true, languages: { js: 1 } }, allFiles: ['README.md','tests/entry.js'] },
    facts: { entries: ['app.js'], hubs: [] }, manifest: { entryPoints: [], services: [], deps: {npm:{}, dev:{}, go:[], pip:[], cargo:[]}, scripts:['test'] } }, 'Build a local viewer');
  for (const expected of ['Build a local viewer', 'app.js', 'tests/entry.js', 'README.md', '"partialScan": true']) assert.ok(out.includes(expected));
});
test('review handoff retains comparison and coverage without raw patches', () => {
  const out = reviewHandoff({
    coverage: { reviewed: 1, skipped: 1, limitations: ['binary skipped'] },
    stats: { filesChanged: 2 }, files: [], mode: 'staged', base: 'HEAD', head: 'INDEX', fingerprint: 'abc',
    comparison: { files: [{ excerpt: 'SECRET_SOURCE' }] },
    findings: [{ source: 'ai', severity: 'medium', rule: 'context', path: 'entry.js', line: 5, message: 'Check control flow.' }],
  });
  assert.match(out,/binary skipped/); assert.match(out,/INDEX/); assert.doesNotMatch(out,/SECRET_SOURCE/);
  assert.match(out, /"verification": "unrecorded"/);
});
test('local account discovery uses fixed GitHub endpoints and returns only picker metadata', async () => {
  const calls = [];
  const data = await accountRepos(2, async () => 'fixture-token', async (url, options) => {
    calls.push(url); assert.equal(options.redirect,'error'); assert.equal(options.headers.authorization,'Bearer fixture-token');
    return url.endsWith('/user') ? Response.json({login:'owner'}) : Response.json([{full_name:'owner/private',private:true,description:'A\nsmall \x1b[32mtool\x1b[0m',secret:'omit'}], {headers:{link:'<next>; rel="next"'}});
  });
  assert.equal(calls.length,2); assert.match(calls[1],/page=2$/);
  assert.deepEqual(data,{login:'owner',page:2,more:true,repos:[{name:'owner/private',description:'A small tool',private:true,url:'https://github.com/owner/private'}]});
  await assert.rejects(accountRepos(-1), /page/);
  await assert.rejects(accountRepos(1, async () => 'expired', async () => new Response(null, { status: 401 })), GithubSignInRequired);
  await assert.rejects(accountRepos(1, async () => 'valid', async () => new Response(null, { status: 403 })), /rate limit/);
});
test('Telegram requires positive allowed IDs and host-configured project aliases', async () => {
  assert.throws(() => botConfig({ONBOARDER_TELEGRAM_TOKEN: config.token, ONBOARDER_TELEGRAM_USERS: '*'}), /numeric/);
  assert.match(await repositoryReply('/summary /etc', config.projects, signal), /Choose an alias/);
  assert.match(await repositoryReply('/summary https://example.org/repo', config.projects, signal), /Choose an alias/);
  const denied = [message(8,8),message(9,-1,'group'),message(9,8),{update_id:1}];
  for (const update of denied) assert.equal(await respond(update,config,signal,()=>assert.fail('Unauthorized access')),undefined);
  assert.equal((await respond(message(9,9),config,signal)).text,'app');
});
test('poller acknowledges ignored and delivered updates only after the reply', async () => {
  const abort = new AbortController(), calls = [];
  const api = async (_token,method,body) => {
    calls.push([method,body]);
    if (calls.length === 1) return [message(8,8),{...message(9,9), update_id:21}];
    if (method === 'getUpdates') { abort.abort(); return []; }
    return {};
  };
  await pollTelegram(config,abort.signal,api);
  assert.deepEqual(calls.map(c=>c[0]),['getUpdates','sendMessage','getUpdates']);
  assert.equal(calls[1][1].chat_id,9); assert.equal(calls[2][1].offset,22);
});

test('GitHub links use the pinned default branch and only named aliases use host credentials', async () => {
  const original = globalThis.fetch, old = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'fixture-private';
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push([url,opts.headers.authorization]);
    if (url.includes('/git/trees/')) return Response.json({tree:[{type:'blob',path:'src/login.ts'}],truncated:true});
    if (url.includes('/commits?')) {
      assert.equal(new URL(url).searchParams.get('sha'), 'release/stable');
      return Response.json([{ sha: 'a'.repeat(40) }]);
    }
    return Response.json({full_name:'owner/repo',size:20,default_branch:'release/stable',language:'JS'});
  };
  try {
    const answer = await repositoryReply('/ask https://github.com/owner/repo.git where is login', new Map(), signal);
    assert.match(answer,/src\/login.ts/); assert.match(answer,/partial tree/);
    assert.ok(calls.at(-1)[0].includes('a'.repeat(40))); assert.ok(calls.every(c=>!c[1]));
    await repositoryReply('/summary mine', new Map([['mine','owner/repo']]), signal);
    assert.equal(calls.at(-1)[1], 'Bearer fixture-private');
  } finally {
    globalThis.fetch = original;
    if (old === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = old;
  }
});

test('account endpoint denies foreign origins and self-hosted owner sessions before reading credentials', async () => {
  const { createServer, CONFIG } = await import('../server/index.js');
  const { DEFAULT_SETTINGS } = await import('../server/config.js');
  for (const mode of ['local','self-hosted']) {
    const server = createServer({...CONFIG, getSettings:async()=>({...DEFAULT_SETTINGS, mode})});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
      for (const [route, method] of [['repos', 'GET'], ['login', 'POST']]) {
        const url = 'http://127.0.0.1:' + server.address().port + '/api/github/account/' + route;
        const response = await fetch(url, {method, headers:mode === 'local' ? {origin:'https://another.example'} : {}});
        assert.equal(response.status,403);
      }
    } finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  }
});

test('terminal account picker signs in, reconnects Git and opens a repository from a later page', { skip: process.platform === 'win32' }, async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { SourcePicker } = await import('../cli/explorer/picker.js');
  const dir = await mkdtemp(path.join(tmpdir(), 'onboarder-picker-'));
  const oldPath = process.env.PATH;
  t.after(async () => { process.env.PATH = oldPath; await rm(dir, { recursive: true, force: true }); });
  process.env.PATH = dir + path.delimiter + oldPath;
  await writeFile(path.join(dir, 'git'), `#!/bin/sh
test -f "${dir}/connected" || exit 1
printf 'password=fixture\\n'
`, { mode: 0o700 });
  await writeFile(path.join(dir, 'gh'), `#!/bin/sh
case "$*" in
  'auth status --hostname github.com --active') exit 1 ;;
  'auth login --hostname github.com --web --git-protocol https')
     printf 'First copy your one-time code: ' >&2
     printf 'ABCD-1234\\n' >&2 ;;
  'auth setup-git --hostname github.com') touch "${dir}/connected" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/user')) return Response.json({ login: 'owner' });
    const page = new URL(url).searchParams.get('page');
    return Response.json([{ full_name: 'owner/repo' + page, private: true, description: 'Example ' + page }],
      { headers: page === '1' ? { link: '<next>; rel="next"' } : {} });
  });
  const output = [], picker = new SourcePicker(dir, line => output.push(line));
  assert.match((await picker.choose('4')).message, /login +Sign in/);
  const connected = await picker.choose('login');
  assert.deepEqual(output, ['  Open https://github.com/login/device and enter ABCD-1234']);
  assert.match(connected.message, /owner\/repo1 \(private\) +· +Example 1/);
  assert.match((await picker.choose('n')).message, /repo2/);
  assert.equal((await picker.choose('1')).target, 'https://github.com/owner/repo2');
});
