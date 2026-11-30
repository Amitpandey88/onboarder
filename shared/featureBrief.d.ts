import type { scanRepo } from './analyzer/scan.js';
import type { Manifest, ScannedFile } from './contracts.js';
type Scan = Awaited<ReturnType<typeof scanRepo>>;
type Scope = {
    kind: 'working-tree' | 'folder';
} | {
    kind: 'commit';
    revision: string;
};
interface FeatureContext {
    scan: Pick<Scan, 'name' | 'scannedAt' | 'stats' | 'allFiles' | 'files' | 'edges'>;
    facts: {
        entries: string[];
    };
    manifest: Manifest;
    name?: string;
}
interface FeatureSymbol {
    name: string;
    line?: number;
}
interface FeatureTarget {
    path: string;
    symbol?: FeatureSymbol | string;
}
export declare function featureSymbols(file?: ScannedFile): FeatureSymbol[];
export declare function resolveFeatureSymbol(file: ScannedFile | undefined, query: string): FeatureSymbol;
export declare function featureBrief({ scan, facts, manifest, name }: FeatureContext, target: FeatureTarget, scope: Scope): {
    reference: string;
    provenance: string;
    path: string;
    sections: {
        title: string;
        items: string[];
    }[];
};
export declare function formatFeatureBrief(brief: ReturnType<typeof featureBrief>, goal?: string): string;
export {};
