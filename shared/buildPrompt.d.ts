import type { Manifest } from './contracts.js';
interface BuildContext {
    scan: {
        name: string;
        stats: {
            filesParsed: number;
            languages: Record<string, number>;
            truncated?: unknown;
        };
        allFiles: string[];
        edges?: {
            from: string;
            to: string;
        }[];
        files?: {
            path: string;
            exports?: {
                name: string;
            }[];
        }[];
    };
    facts: {
        entries: string[];
        hubs: {
            path: string;
            fanIn: number;
        }[];
    };
    manifest: Manifest;
    name?: string;
}
export declare function evidenceLabel(value: unknown): string;
export declare function buildPrompt({ scan, facts, manifest, name }: BuildContext, goal?: string): string;
export {};
