// GGUF header reader for user-added model files. (skeleton)
export type GgufMeta = { name: string | null; architecture: string | null; contextLength: number | null; chatTemplate: string | null; tensorCount: number; requiredBytes: number };
export type GgufResult = { ok: true; meta: GgufMeta } | { ok: false; code: 'not_gguf' | 'truncated' | 'too_large' | 'unsupported' | 'need_more'; message: string; needed?: number };
export function parseGguf(_bytes: Uint8Array, _fileSize: number, _maxBytes: number): GgufResult { return { ok: false, code: 'not_gguf', message: '' }; }
export function checkModelSize(_size: number, _maxBytes: number): { ok: true } | { ok: false; code: 'too_large' | 'not_gguf'; message: string } { return { ok: true }; }
