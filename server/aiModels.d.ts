import type { ServerResponse } from 'node:http';
export declare function handleAiModels(res: ServerResponse, body: unknown, allowLocal: boolean, fetchImpl?: typeof fetch): Promise<void>;
