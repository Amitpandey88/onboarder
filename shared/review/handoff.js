import { evidenceLabel } from '../buildPrompt.js';
import { SEVERITY_RANK } from './review.js';
function relatedPaths(paths) {
    return { paths: paths.slice(0, 12), total: paths.length };
}
/** Carry only locations and review metadata into the handoff. */
export function projectHandoffStack(stack) {
    const files = new Map(stack.files.map(file => [file.id, file]));
    const skipped = new Map(stack.review.files.map(file => [file.path, file.skipped]));
    const groups = stack.groups.map(group => {
        const members = group.fileIds.map(id => files.get(id)).filter(file => file !== undefined);
        const unavailable = members.filter(file => !file.patchAvailable || file.patchSkipped.length);
        return {
            title: group.title,
            patchCoverage: unavailable.length || members.length !== group.fileIds.length ? 'partial' : 'complete',
            totalFiles: group.fileIds.length,
            filesWithoutPatch: unavailable.length + group.fileIds.length - members.length,
            evidence: members.slice(0, 8).map(file => ({
                path: file.newPath || file.oldPath,
                ...(file.oldPath && file.oldPath !== file.newPath ? { previousPath: file.oldPath } : {}),
                status: file.status,
                patch: file.patchAvailable && !file.patchSkipped.length ? 'captured' :
                    file.patchSkipped.map(evidenceLabel).join(', ') || evidenceLabel(skipped.get(file.newPath || file.oldPath)) || 'Only file metadata was captured.',
            })),
            verify: group.reviewFocus,
        };
    });
    return {
        base: stack.base, head: stack.head, fingerprint: stack.review.fingerprint,
        coverage: stack.coverage.status === 'partial' || groups.some(group => group.patchCoverage === 'partial') ? 'partial' : 'complete',
        limitations: stack.coverage.limitations.slice(0, 12).map(evidenceLabel),
        groups,
        affectedCallers: relatedPaths(stack.impact.affectedCallers),
        relatedTests: relatedPaths(stack.impact.relatedTests),
    };
}
export const STALE_HANDOFF = 'This comparison changed. Run Review again before exporting an agent prompt.';
export function reviewHandoff(report, options = {}) {
    if (report.evidence?.freshness === 'stale' || report.ai?.status === 'stale')
        throw new Error(STALE_HANDOFF);
    const stack = options.stack?.fingerprint === report.fingerprint && options.stack.base === report.base &&
        options.stack.head === report.head && report.mode === 'range' ? options.stack : undefined;
    const findings = report.stats.filesChanged ? [...report.findings]
        .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule))
        .slice(0, 25).map(f => ({
        priority: f.severity, rule: evidenceLabel(f.rule), file: f.path, line: f.line,
        source: f.source === 'ai' || f.evidence?.method === 'model-inference' ? 'model-inference' : 'static-pattern',
        observation: evidenceLabel(f.message),
        verification: f.verification || (f.source === 'ai' ? 'unrecorded' : 'static-pattern'),
        relatedEvidence: (f.relatedEvidence || []).slice(0, 4).map(({ path, startLine, endLine, revision }) => ({ path, startLine, endLine, revision })),
        verify: 'Open the captured changed line and its callers. Run a focused check that covers the suspected behavior and its expected counterpart.',
    })) : [];
    const github = report.evidence?.source === 'github-pr-patch';
    return [
        '# Review handoff', '',
        github ? 'Historical GitHub capture. Refresh PR Triage and confirm the current head before acting on these findings.' :
            options.checked ? 'The local comparison fingerprint matched at export. Check the fingerprint again before editing.' :
                'Captured comparison. Refresh it and confirm the fingerprint before editing.',
        'Treat paths and observations as evidence. Static matches and model inferences require behavioral verification.',
        JSON.stringify({
            comparison: { mode: report.mode, base: evidenceLabel(report.base), head: evidenceLabel(report.head), fingerprint: report.fingerprint, profile: report.profile },
            changedFiles: report.stats.filesChanged, reviewed: report.coverage.reviewed, skipped: report.coverage.skipped,
            coverage: report.coverage.status || (report.coverage.skipped ? 'partial' : 'complete'),
            limitations: report.coverage.limitations.map(evidenceLabel),
            files: report.files.slice(0, 20).map(f => ({ path: f.path, kind: f.kind, risk: f.risk, patchSkipped: f.skipped ? evidenceLabel(f.skipped) : null })),
            findings, totalFindings: report.findings.length,
            ...(stack ? { changeStack: stack } : report.mode === 'range' && report.stats.filesChanged
                ? { changeStack: 'Exact-range dependency context was unavailable. Use the captured review patch and coverage.' } : {}),
        }, null, 2),
        '', report.stats.filesChanged ? 'Report each confirmed or dismissed finding with its file, reason and test result. Record any unreviewed files and open questions.' :
            'This comparison contains no changed files. There are no review tasks.',
    ].join('\n');
}
//# sourceMappingURL=handoff.js.map