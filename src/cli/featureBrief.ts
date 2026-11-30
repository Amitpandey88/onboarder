import { expandHome } from '../server/paths.js';
import { revisionFileSource } from '../server/intelligence/workspace.js';
import { computeFacts } from '../shared/analyzer/graph.js';
import { scanRepo } from '../shared/analyzer/scan.js';
import { detectManifest } from '../shared/analyzer/services.js';
import { featureBrief, formatFeatureBrief } from '../shared/featureBrief.js';
import { closeRemote, isGitUrl, openRepoOrClone } from './explorer/session.js';
import { scanOptionsFromFlags } from './scanOptions.js';

interface BriefFlags {
  file?: string;
  symbol?: string;
  revision?: string;
  goal?: string;
  maxFiles?: string;
  maxFileSize?: string;
  readConcurrency?: string;
}

export async function runFeatureBrief(folder: string, flags: BriefFlags) {
  const path = flags.file?.replace(/^(?:\.\/)+/, '');
  if (!path) throw new Error('Supply a repository-relative file with --file.');
  const options = scanOptionsFromFlags({ ...flags });
  const target = { path, symbol: flags.symbol };
  if (flags.revision !== undefined) {
    if (!flags.revision.trim() || isGitUrl(folder)) throw new Error('Use --revision with a Git reference and a local checkout.');
    const { revision, source } = await revisionFileSource(expandHome(folder), flags.revision);
    const scan = await scanRepo(source, options);
    const manifest = await detectManifest(source);
    const captured = { scan, manifest, facts: computeFacts(scan, manifest) };
    return formatFeatureBrief(featureBrief(captured, target, { kind: 'commit', revision }), flags.goal);
  }
  const repo = await openRepoOrClone(folder, options);
  try {
    return formatFeatureBrief(featureBrief(repo, target, { kind: 'working-tree' }), flags.goal);
  } finally {
    await closeRemote(repo);
  }
}
