import type { ChangeStackResult } from '../shared/changeStack/contracts.js';
import type { ReviewReport } from '../shared/review/contracts.js';
export interface ChangeStackOptions {
    base: string;
    head: string;
    semantic?: boolean;
    signal?: AbortSignal;
}
/**
 * Compare two immutable Git revisions and attach the exact Review evidence.
 * The Review snapshot is the source of patch text, stats and skipped-file reasons,
 * so Change Stack never presents a second, differently-bounded diff.
 */
export declare function changeStack(root: string, options: ChangeStackOptions): Promise<ChangeStackResult>;
/** Enrich the existing comparison without rereading its diff or changing its profile. */
export declare function reviewHandoffStack(root: string, review: ReviewReport, signal?: AbortSignal): Promise<{
    base: string;
    head: string;
    fingerprint: string;
    coverage: string;
    limitations: string[];
    groups: {
        title: string;
        patchCoverage: string;
        totalFiles: number;
        filesWithoutPatch: number;
        evidence: {
            path: string;
            previousPath?: string;
            status: string;
            patch: string;
        }[];
        verify: string;
    }[];
    affectedCallers: {
        paths: string[];
        total: number;
    };
    relatedTests: {
        paths: string[];
        total: number;
    };
}>;
