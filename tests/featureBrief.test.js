import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runFeatureBrief } from '../cli/featureBrief.js';
import { featureSymbols, resolveFeatureSymbol } from '../shared/featureBrief.js';

const bin = fileURLToPath(new URL('../bin/onboarder.js', import.meta.url));
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
async function fixture(t, files) {
  const root = await mkdtemp(path.join(tmpdir(), 'onboarder-feature-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, value);
  }
  return root;
}

test('committed TypeScript evidence ties the selected declaration and test to real paths and survives a working-tree rename', async t => {
  const root = await fixture(t, {
    'package.json': '{"name":"cart","main":"src/main.ts"}',
    'src/main.ts': 'import { checkout } from "./checkout.js";\ncheckout();\n',
    'src/checkout.ts': 'import { total } from "./pricing.js";\nexport function checkout() { return total(); }\n',
    'src/pricing.ts': 'export function total() { return 42; }\n',
    'tests/checkout.test.ts': 'import { checkout } from "../src/checkout.js";\nif (checkout() !== 42) throw Error("total");\n',
  });
  git(root, 'init', '-q');
  git(root, 'add', '.');
  git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Cart');
  const revision = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'src/checkout.ts'), 'export function placeOrder() { return 42; }\n');
  const result = spawnSync(process.execPath, [bin, 'build-prompt', root, '--file', 'src/checkout.ts', '--symbol', 'checkout:2',
    '--goal', 'Implement a cart checkout', '--revision', 'HEAD'], { encoding: 'utf8', env: { ...process.env, ONBOARDER_NO_UPDATE_CHECK: '1' } });
  assert.equal(result.status, 0, result.stderr);
  const brief = result.stdout;
  assert.match(brief, new RegExp('Git revision ' + revision));
  assert.match(brief, /Goal: Implement a cart checkout/);
  assert.match(brief, /"src\/checkout.ts":2 · "checkout"/);
  assert.match(brief, /Entry-to-file import path: "src\/main.ts" → "src\/checkout.ts"/);
  assert.match(brief, /Test import path: "tests\/checkout.test.ts" → "src\/checkout.ts"/);
  assert.match(brief, /Files that import this name: .*"src\/main.ts"/);
  assert.match(brief, /Direct repository imports: "src\/pricing.ts"/);
  assert.match(brief, /Which of the import relationships are exercised at runtime/);
  for (const match of brief.matchAll(/"([^"]+\.ts)"/g)) git(root, 'cat-file', '-e', revision + ':' + match[1]);
  await assert.rejects(runFeatureBrief(root, { file: 'src/checkout.ts', symbol: 'checkout' }), /Symbol was not found/);
  assert.match(await runFeatureBrief(root, { file: 'src/checkout.ts', symbol: 'placeOrder' }), /Working-tree scan/);
  const legacy = spawnSync(process.execPath, [bin, 'build-prompt', root], { encoding: 'utf8' });
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.match(legacy.stdout, /^# Project build prompt/);
});

test('Python feature brief follows chained import paths and shows the same three sections', async t => {
  const root = await fixture(t, {
    'main.py': 'from worker import process\nif __name__ == "__main__":\n    process()\n',
    'worker.py': 'from parser import parse\ndef process():\n    return adjust(parse())\ndef adjust(value):\n    return value\n',
    'parser.py': 'def parse():\n    return 42\n',
    'tests/test_main.py': 'import main\ndef test_worker():\n    assert main.process() == 42\n',
  });
  const brief = await runFeatureBrief(root, { file: 'worker.py', symbol: 'process' });
  assert.match(brief, /"worker.py":2 · "process" · python/);
  assert.match(brief, /Entry-to-file import path: "main.py" → "worker.py"/);
  assert.match(brief, /Test import path: "tests\/test_main.py" → "main.py" → "worker.py"/);
  assert.match(brief, /Direct repository imports: "parser.py"/);
  assert.match(brief, /Local call names detected: "adjust"/);
  assert.deepEqual([...brief.matchAll(/^## (.*)$/gm)].map(match => match[1]), [
    'Observed behavior', 'Design decisions for the new project', 'Unanswered questions',
  ]);
});

test('partial scan gives unsupported files a usable brief and never cites omitted paths', async t => {
  const root = await fixture(t, {
    'config.yaml': 'launch: service\n',
    'omitted/impl.ts': 'export function run() {}\n',
  });
  const brief = await runFeatureBrief(root, { file: 'config.yaml', maxFiles: '1' });
  assert.match(brief, /Selected "config.yaml"/);
  assert.match(brief, /did not yield a parsed outline/);
  assert.match(brief, /reached its file limit/);
  assert.doesNotMatch(brief, /omitted\/impl.ts/);
  await assert.rejects(runFeatureBrief(root, { file: 'omitted/impl.ts', maxFiles: '1' }), /outside the captured scan/);
});

test('duplicate declarations require the exact line, while repeated analyzer observations are deduplicated', () => {
  const file = {
    functions: [{ name: 'run', line: 3 }, { name: 'run', line: 12 }],
    classes: [], exports: [{ name: 'run' }, { name: 'run', line: 3 }],
  };
  assert.deepEqual(featureSymbols(file), [{ name: 'run', line: 3 }, { name: 'run', line: 12 }]);
  assert.throws(() => resolveFeatureSymbol(file, 'run'), /multiple declarations/);
  assert.deepEqual(resolveFeatureSymbol(file, 'run:12'), { name: 'run', line: 12 });
});
