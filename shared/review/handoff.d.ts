import type { ReviewReport } from './contracts.js';
import type { ChangeStackResult } from '../changeStack/contracts.js';
/** Carry only locations and review metadata into the handoff. */
export declare function projectHandoffStack(stack: ChangeStackResult): {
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
};
interface HandoffOptions {
    checked?: boolean;
    stack?: ReturnType<typeof projectHandoffStack>;
}
export declare const STALE_HANDOFF = "This comparison changed. Run Review again before exporting an agent prompt.";
export declare function reviewHandoff(report: ReviewReport, options?: HandoffOptions): string;
export {};
