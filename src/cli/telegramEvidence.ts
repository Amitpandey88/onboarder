import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { GithubClient, githubToken } from './agent/github.js';
import { GithubSourceReader } from './agent/gitSource.js';
import { safeRelative } from './agent/files.js';
import { gitRead, revisionFileSource, evidenceText } from '../server/intelligence/workspace.js';

export interface TelegramEvidence {
  revision: string;
  partial: boolean;
  excerpts: { path: string; from: number; to: number; text: string }[];
}

export function safeTelegramText(text: string, credentials: readonly string[] = []) {
  for (const secret of credentials) if (secret.length >= 4) text = text.split(secret).join('[redacted]');
  return evidenceText(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, ' ');
}

function commit(value: unknown) {
  if (typeof value !== 'string' || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(value)) throw new Error('Project has no readable commit.');
  return value;
}

async function localRoot(target: string, signal: AbortSignal) {
  const root = await realpath(target);
  const top = (await gitRead(root, ['rev-parse', '--show-toplevel'], signal)).replace(/\r?\n$/, '');
  if (root !== await realpath(top)) throw new Error('Configure the local Git repository root.');
  return root;
}

async function githubHead(client: GithubClient) {
  const info = (await client.request('')).data as { full_name?: string; default_branch?: string } | null;
  if (info?.full_name?.toLowerCase() !== client.repository.toLowerCase() || !info.default_branch) throw new Error('GitHub project is unavailable.');
  const query = new URLSearchParams({ sha: info.default_branch, per_page: '1' });
  const { data } = await client.request('/commits?' + query);
  return commit(Array.isArray(data) ? data[0]?.sha : undefined);
}

export async function telegramRevision(target: string, signal: AbortSignal) {
  if (!isAbsolute(target)) return githubHead(new GithubClient(target, { token: githubToken(), signal }));
  return commit((await gitRead(await localRoot(target, signal), ['rev-parse', '--verify', 'HEAD^{commit}'], signal)).trim());
}

const commonWords = new Set('about and are can code does file find for how into its of show that the this what when where which with work'.split(' '));
const keywords = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) || []).filter(term => !commonWords.has(term)))].slice(0, 14);

function permittedPath(path: string) {
  if (!path || path.length > 140 || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(path)) return false;
  try { safeRelative(path); } catch { return false; }
  if (/(?:^|\/)(?:\.[^/]+|node_modules|vendor|dist|secrets?|credentials?)(?:\/|$)|(?:^|[._/-])(?:secrets?|credentials?|passwords?|tokens?|id_rsa)(?:[._/-]|$)/i.test(path)) return false;
  return /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|cs|php|swift|c|h|cc|cpp|sql|md|rst|toml)$/i.test(path) ||
    /(?:^|\/)(?:package\.json|Cargo\.toml|go\.mod|Makefile)$/i.test(path);
}

function excerpt(path: string, source: string, terms: string[], credentials: readonly string[]) {
  const lines = safeTelegramText(source, credentials).split('\n');
  const index = lines.findIndex(line => terms.some(term => line.toLowerCase().includes(term)));
  const from = Math.max(0, index - 2);
  const snippet = [];
  let bytes = 0;
  for (const line of lines.slice(from, from + 8)) {
    const clipped = Array.from(line.trimEnd()).slice(0, 110).join('');
    bytes += Buffer.byteLength(clipped) + 1;
    if (bytes > 480) break;
    snippet.push(clipped);
  }
  if (!snippet.join('').trim()) return undefined;
  return { path: safeTelegramText(path, credentials), from: from + 1, to: from + snippet.length, text: snippet.join('\n') };
}

export async function telegramEvidence(target: string, question: string, signal: AbortSignal, credentials: readonly string[]): Promise<TelegramEvidence> {
  let paths: string[], revision: string, read: (file: string) => Promise<string>;
  if (isAbsolute(target)) {
    const capture = await revisionFileSource(await localRoot(target, signal), 'HEAD', signal);
    revision = commit(capture.revision);
    paths = capture.paths;
    read = file => capture.source.read(file);
  } else {
    const client = new GithubClient(target, { token: githubToken(), signal });
    revision = await githubHead(client);
    const snapshot = (await client.request('/git/trees/' + revision + '?recursive=1')).data as { tree?: { path: string; type: string }[] } | null;
    if (!Array.isArray(snapshot?.tree)) throw new Error('GitHub returned no repository tree.');
    paths = snapshot.tree.filter(item => item?.type === 'blob' && typeof item.path === 'string').map(item => item.path);
    const reader = new GithubSourceReader(client);
    read = async file => (await reader.read(file, revision)).content;
  }
  const terms = keywords(question), lowerQuestion = question.toLowerCase();
  const candidates = paths.filter(permittedPath).map(path => {
    const lower = path.toLowerCase();
    const match = terms.filter(term => lower.includes(term)).length;
    const priority = /^(?:readme\.[^.]+|package\.json|go\.mod|cargo\.toml)$/i.test(path) ? 1 : 0;
    return { path, score: (lowerQuestion.includes(lower) ? 100 : 0) + 4 * match + priority };
  }).filter(item => item.score).sort((a, b) => b.score - a.score || a.path.length - b.path.length);
  const excerpts: TelegramEvidence['excerpts'] = [];
  for (const { path } of candidates.slice(0, 5)) {
    signal.throwIfAborted();
    try {
      const found = excerpt(path, await read(path), terms, credentials);
      if (found) excerpts.push(found);
      if (excerpts.length === 3) break;
    } catch {
      signal.throwIfAborted();
    }
  }
  return { revision, partial: true, excerpts };
}

export async function telegramDigest(target: string, signal: AbortSignal, credentials: readonly string[]) {
  if (isAbsolute(target)) {
    const root = await localRoot(target, signal);
    const sha = commit((await gitRead(root, ['rev-parse', '--verify', 'HEAD^{commit}'], signal)).trim());
    const entries = (await gitRead(root, ['log', '-5', '--format=%h %s', sha, '--'], signal)).trim().split('\n');
    return [sha.slice(0, 12), ...entries.map(entry => safeTelegramText(entry, credentials).slice(0, 200))].join('\n');
  }
  const client = new GithubClient(target, { token: githubToken(), signal });
  const sha = await githubHead(client);
  const { data } = await client.request('/commits?' + new URLSearchParams({ sha, per_page: '5' }));
  if (!Array.isArray(data) || data[0]?.sha !== sha) throw new Error('GitHub digest revision is unavailable.');
  return [sha.slice(0, 12), ...data.slice(0, 5).map(item => {
    const subject = typeof item.commit?.message === 'string' ? item.commit.message.split('\n')[0] : '';
    return commit(item.sha).slice(0, 12) + ' ' + safeTelegramText(subject, credentials).slice(0, 180);
  })].join('\n');
}
