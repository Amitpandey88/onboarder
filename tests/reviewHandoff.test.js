import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleReview } from '../server/apiReview.js';
import { changeStack, reviewHandoffStack } from '../server/changeStack.js';
import { openSession } from '../server/sessions.js';
import { runReview } from '../server/review.js';
import { projectHandoffStack, reviewHandoff } from '../shared/review/handoff.js';

const git = (root, ...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', root, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const cli = fileURLToPath(new URL('../bin/onboarder.js', import.meta.url));
function payload(markdown) {
  const start = markdown.indexOf('\n{\n') + 1;
  return JSON.parse(markdown.slice(start, markdown.indexOf('\n}\n', start) + 2));
}
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'review-handoff-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 7; }\n');
  await writeFile(path.join(root, 'caller.js'), 'import { total } from "./app.js";\nexport const result = total();\n');
  await writeFile(path.join(root, 'tests/caller.test.js'), 'import { result } from "../caller.js";\nif (result !== 7) throw Error("unexpected total");\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  commit(root, 'baseline');
  return root;
}
function commit(root, name) {
  git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', name);
  return git(root, 'rev-parse', 'HEAD');
}
async function request(root, body) {
  const response = new EventEmitter();
  response.writeHead = status => { response.status = status; };
  response.end = text => { response.body = JSON.parse(text); response.writableEnded = true; };
  await handleReview(response, { scanId: openSession({ root }), ...body });
  return { status: response.status, body: response.body };
}

test('exact-range handoff binds groups, caller/test impact and partial patches to the original fingerprint', async t => {
  const root = await fixture(t);
  const base = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 8; }\n');
  await writeFile(path.join(root, 'data.bin'), Buffer.from([0, 1, 2]));
  git(root, 'add', '.');
  const head = commit(root, 'change implementation and asset');
  const options = { mode: 'range', base, head, profile: 'focused' };
  const report = await runReview(root, options);
  const checked = await request(root, { ...options, handoffFingerprint: report.fingerprint });
  assert.equal(checked.status, 200);
  const out = payload(reviewHandoff(report, { checked: true, stack: checked.body.stack }));
  assert.equal(out.comparison.fingerprint, report.fingerprint);
  assert.equal(out.comparison.profile, 'focused');
  assert.equal(out.changeStack.base, base);
  assert.equal(out.changeStack.head, head);
  assert.equal(out.changeStack.coverage, 'partial');
  assert.ok(out.changeStack.groups.some(group => group.patchCoverage === 'partial' && group.evidence.some(file => file.path === 'data.bin')));
  assert.ok(out.changeStack.groups.every(group => group.verify && group.evidence.length));
  assert.ok(out.changeStack.affectedCallers.paths.includes('caller.js'));
  assert.ok(out.changeStack.relatedTests.paths.includes('tests/caller.test.js'));
  assert.equal(payload(reviewHandoff(report, { stack: { ...checked.body.stack, fingerprint: 'other' } })).changeStack.includes('unavailable'), true);
  const result = await changeStack(root, { base, head });
  assert.equal(projectHandoffStack(result).fingerprint, result.review.fingerprint);
  assert.deepEqual((await request(root, { ...options, handoffFingerprint: report.fingerprint, handoffStack: false })).body, {
    fingerprint: report.fingerprint,
  });
  assert.doesNotMatch(reviewHandoff(report, { stack: checked.body.stack }), /return 8|@@/);
  const exported = spawnSync(process.execPath, [cli, 'review', root, '--base', base, '--head', head, '--profile', 'focused', '--prompt'],
    { encoding: 'utf8' });
  assert.equal(exported.status, 0, exported.stderr);
  assert.deepEqual(payload(exported.stdout).changeStack, out.changeStack);
});

test('review handoff remains available when the exact comparison lacks usable architecture evidence', async t => {
  const root = await fixture(t);
  const base = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, '.onboarder.json'), '{');
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 8; }\n');
  git(root, 'add', '.');
  const head = commit(root, 'incomplete architecture configuration');
  const options = { mode: 'range', base, head };
  const report = await runReview(root, options);
  const checked = await request(root, { ...options, handoffFingerprint: report.fingerprint });
  assert.equal(checked.status, 200);
  assert.equal(checked.body.stack, undefined);
  const out = payload(reviewHandoff(report, { checked: true }));
  assert.equal(out.comparison.head, head);
  assert.match(out.changeStack, /context was unavailable/);
});

test('staged export stays bound to the index and refuses a newly staged change', async t => {
  const root = await fixture(t);
  const options = { mode: 'staged', base: 'HEAD' };
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 8; }\n');
  git(root, 'add', 'app.js');
  const report = await runReview(root, options);
  const body = { ...options, handoffFingerprint: report.fingerprint };
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 9; }\n');
  const matched = await request(root, body);
  assert.equal(matched.status, 200);
  assert.equal(matched.body.stack, undefined);
  assert.equal(payload(reviewHandoff(report, { checked: true })).comparison.mode, 'staged');
  git(root, 'add', 'app.js');
  const stale = await request(root, body);
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /Run Review again/);
  assert.equal((await request(root, { ...body, ai: true })).status, 400);
});

test('moving a requested branch requires a fresh review, while an empty diff yields no tasks', async t => {
  const root = await fixture(t);
  const base = git(root, 'rev-parse', 'HEAD');
  const empty = await runReview(root, { mode: 'range', base, head: base });
  const stack = await reviewHandoffStack(root, empty);
  assert.equal(stack, undefined);
  const markdown = reviewHandoff(empty, { checked: true, stack });
  assert.match(markdown, /no review tasks/);
  assert.deepEqual(payload(markdown).findings, []);
  assert.equal(payload(markdown).changeStack, undefined);
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 11; }\n');
  git(root, 'add', 'app.js');
  commit(root, 'move main');
  assert.equal((await request(root, { mode: 'range', base, head: 'main', handoffFingerprint: empty.fingerprint })).status, 409);
});

test('a shallow clone reports missing history instead of exporting another comparison', async t => {
  const root = await fixture(t);
  const base = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 11; }\n');
  git(root, 'add', 'app.js');
  commit(root, 'head');
  const parent = await mkdtemp(path.join(os.tmpdir(), 'review-handoff-shallow-'));
  t.after(() => rm(parent, {recursive:true, force:true}));
  const shallow = path.join(parent, 'checkout');
  git(parent, 'clone', '--quiet', '--depth=1', pathToFileURL(root).href, shallow);
  const result = spawnSync(process.execPath, [cli, 'review', shallow, '--base', base, '--head', 'HEAD', '--prompt'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Shallow clones may not contain older commits/);
  assert.equal(result.stdout, '');
});

test('handoff identifies model inference and prioritizes by severity without exporting source excerpts', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'app.js'), 'export function total() { return 11; }\n');
  const report = await runReview(root);
  const finding = { path: 'app.js', line: 1, message: 'Check the returned value', excerpt: 'PRIVATE_EXCERPT' };
  report.findings = [
    { ...finding, rule: 'style', severity: 'low', source: 'static' },
    { ...finding, rule: 'result-model', severity: 'high', source: 'ai', verification: 'evidence-validated',
      relatedEvidence: [{ path: 'caller.js', startLine: 1, endLine: 2, revision: 'capture', text: 'PRIVATE_CONTEXT' }] },
  ];
  const markdown = reviewHandoff(report);
  const out = payload(markdown);
  assert.deepEqual(out.findings.map(item => item.source), ['model-inference', 'static-pattern']);
  assert.ok(out.findings.every(item => item.verify && item.file && item.line));
  assert.deepEqual(out.findings[0].relatedEvidence, [{ path: 'caller.js', startLine: 1, endLine: 2, revision: 'capture' }]);
  assert.doesNotMatch(markdown, /PRIVATE_CONTEXT|PRIVATE_EXCERPT/);
  assert.throws(() => reviewHandoff({ ...report, evidence: { ...report.evidence, freshness: 'stale' } }), /Run Review again/);
});
