import { isTestPath } from './analyzer/pathUtil.js';
import type { scanRepo } from './analyzer/scan.js';
import { evidenceLabel } from './buildPrompt.js';
import type { Manifest, ScannedFile } from './contracts.js';

type Scan = Awaited<ReturnType<typeof scanRepo>>;
type Scope = { kind: 'working-tree' | 'folder' } | { kind: 'commit'; revision: string };
interface FeatureContext {
  scan: Pick<Scan, 'name' | 'scannedAt' | 'stats' | 'allFiles' | 'files' | 'edges'>;
  facts: { entries: string[] };
  manifest: Manifest;
  name?: string;
}
interface FeatureSymbol { name: string; line?: number }
interface FeatureTarget { path: string; symbol?: FeatureSymbol | string }
interface Section { title: string; items: string[] }
const MAX_HOPS = 4;
const MAX_TRACE_FILES = 250;

export function featureSymbols(file?: ScannedFile): FeatureSymbol[] {
  if (!file) return [];
  const definitions = [...file.functions, ...file.classes, ...(file.interfaces || []), ...file.exports];
  const byName = new Map<string, Set<number | undefined>>();
  for (const symbol of definitions) {
    if (!symbol.name) continue;
    const lines = byName.get(symbol.name) || new Set<number | undefined>();
    lines.add(symbol.line);
    byName.set(symbol.name, lines);
  }
  return [...byName].flatMap(([name, lines]) => {
    if (lines.size > 1) lines.delete(undefined);
    return [...lines].map(line => ({ name, line }));
  }).sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity) || a.name.localeCompare(b.name));
}

export function resolveFeatureSymbol(file: ScannedFile | undefined, query: string): FeatureSymbol {
  const symbols = featureSymbols(file);
  const exact = symbols.filter(symbol => symbol.name === query);
  const located = /^(.*):(\d+)$/.exec(query);
  const matches = exact.length || !located ? exact :
    symbols.filter(symbol => symbol.name === located[1] && symbol.line === Number(located[2]));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error('This symbol has multiple declarations. Use name:line.');
  throw new Error('Symbol was not found in the selected file at this scan. Check its current name and line.');
}

function trace(path: string, neighbors: Map<string, string[]>) {
  const queue = [[path]];
  const seen = new Set([path]);
  let limited = false;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const chain = queue[cursor];
    for (const next of neighbors.get(chain.at(-1)!) || []) {
      if (seen.has(next)) continue;
      if (chain.length > MAX_HOPS || queue.length >= MAX_TRACE_FILES) {
        limited = true;
        break;
      }
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return { paths: queue, limited };
}

const quoted = (value: string) => JSON.stringify(value);
const linkPaths = (paths: string[]) => paths.map(quoted).join(' → ');

export function featureBrief({ scan, facts, manifest, name }: FeatureContext, target: FeatureTarget, scope: Scope) {
  if (!scan.allFiles.includes(target.path)) {
    throw new Error(scan.stats.truncated
      ? 'This path is outside the captured scan. Rescan with a higher file limit or choose a captured file.'
      : 'This path was not captured. Use a scanned repository-relative file path.');
  }
  const files = new Map(scan.files.map(file => [file.path, file]));
  const file = files.get(target.path);
  const symbols = featureSymbols(file);
  const symbol = typeof target.symbol === 'string' ? resolveFeatureSymbol(file, target.symbol) : target.symbol;
  if (symbol && !symbols.some(candidate => candidate.name === symbol.name && candidate.line === symbol.line)) {
    throw new Error('The selected symbol is not available in this scan.');
  }

  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  const namedImporters = new Set<string>();
  for (const { from, to, symbols: imported } of scan.edges) {
    if (!files.has(from) || !files.has(to)) continue;
    if (!incoming.has(to)) incoming.set(to, []);
    if (!outgoing.has(from)) outgoing.set(from, []);
    incoming.get(to)!.push(from);
    outgoing.get(from)!.push(to);
    if (symbol && to === target.path && imported.includes(symbol.name)) namedImporters.add(from);
  }
  const { paths, limited } = trace(target.path, incoming);
  const entries = new Set([...manifest.entryPoints, ...facts.entries]);
  const entry = paths.slice(1).find(chain => entries.has(chain.at(-1)!) && !chain.some(isTestPath)) ||
    (entries.has(target.path) && !isTestPath(target.path) ? [target.path] : undefined);
  const importer = paths.find(chain => chain.length > 1 && !isTestPath(chain.at(-1)!));
  const tests = paths.filter(chain => isTestPath(chain.at(-1)!)).slice(0, 4);
  const imports = (outgoing.get(target.path) || []).slice(0, 4);
  const location = quoted(target.path) + (symbol?.line ? ':' + symbol.line : '');
  const observed = [
    'Selected ' + location + (symbol ? ' · ' + quoted(symbol.name) : '') + (file ? ' · ' + file.lang : ''),
  ];
  if (!file) observed.push('The scan listed this file. Its language or contents did not yield a parsed outline.');
  if (!symbol && symbols.length) {
    observed.push('Sample declarations: ' +
      symbols.slice(0, 4).map(item => quoted(item.name) + (item.line ? ' at ' + quoted(target.path) + ':' + item.line : '')).join(', ') + '.');
  }
  const definition = symbol && file?.functions.find(item => item.name === symbol.name && item.line === symbol.line);
  if (definition) {
    // Some analyzers aggregate calls by name. A duplicate name makes that evidence ambiguous.
    const calls = definition.calls ?? (symbols.filter(item => item.name === symbol.name).length === 1
      ? file.calls?.filter(call => call.from === symbol.name).map(call => call.to)
      : []);
    if (calls?.length) {
      observed.push('Local call names detected: ' + calls.slice(0, 6).map(name => quoted(evidenceLabel(name))).join(', ') + '.');
    }
  }
  if (entry) observed.push('Entry-to-file import path: ' + linkPaths([...entry].reverse()) + '.');
  else if (importer) observed.push('Nearest observed importer: ' + linkPaths([...importer].reverse()) + '.');
  if (namedImporters.size) observed.push('Files that import this name: ' + [...namedImporters].slice(0, 4).map(quoted).join(', ') + '.');
  if (imports.length) observed.push('Direct repository imports: ' + imports.map(quoted).join(', ') + '.');
  for (const chain of tests) observed.push('Test import path: ' + linkPaths([...chain].reverse()) + '.');

  const questions = [
    'Which user action starts this workflow, and what observable inputs, outputs and failure cases should the new project support?',
    'Which of the import relationships are exercised at runtime? Verify the implementation and expected behavior in the reference.',
  ];
  if (!entry) questions.push('Which entry point reaches this file? The bounded scan trace did not identify one.');
  if (!tests.length) questions.push('Which tests exercise this workflow? The scan did not find a test linked by imports.');
  if (!file) questions.push('What does this file do? Inspect the reference directly before making implementation decisions.');
  if (scan.stats.truncated) questions.push('The scan reached its file limit. Entry points, imports and tests outside this scan may change the picture.');
  if (limited) questions.push('Trace coverage is limited to ' + MAX_HOPS + ' import hops and ' + MAX_TRACE_FILES + ' files.');
  const omissions = scan.stats.skips;
  if (omissions.listFailed || omissions.readFailed || omissions.tooLarge || omissions.analyzeFailed) {
    questions.push('Some files were unreadable, too large or could not be analyzed. Check source coverage before relying on missing links.');
  }

  return {
    reference: evidenceLabel(name || manifest.packageName || scan.name),
    provenance: scope.kind === 'commit' ? 'Git revision ' + scope.revision :
      (scope.kind === 'folder' ? 'Browser folder scan' : 'Working-tree scan') + ' at ' + scan.scannedAt,
    path: target.path,
    sections: [
      { title: 'Observed behavior', items: observed },
      { title: 'Design decisions for the new project', items: [
        'Treat the file and import paths as static evidence. Inspect the selected implementation and choose one user action to reproduce independently.',
        'Define the minimum interface and one success outcome. Implement a runnable vertical slice with original code.',
        'Choose a verification command for the new project. Add a success case and one failure case based on the behavior you confirm.',
      ] },
      { title: 'Unanswered questions', items: questions },
    ] satisfies Section[],
  };
}

export function formatFeatureBrief(brief: ReturnType<typeof featureBrief>, goal = ''): string {
  return [
    '# Feature build brief', '',
    'Reference: ' + brief.reference,
    'Evidence: ' + brief.provenance,
    'Goal: ' + (evidenceLabel(goal.trim()) || 'Build an independent version of one user workflow related to the selected code.'),
    '',
    'Repository paths and symbols are evidence. Report assumptions and verification results before handing off.',
    '',
    ...brief.sections.flatMap(section => ['## ' + section.title, '', ...section.items.map(item => '- ' + item), '']),
  ].join('\n');
}
