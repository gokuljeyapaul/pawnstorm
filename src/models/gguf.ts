// Reading a GGUF model file the user brings (A12): its name, architecture, trained context length
// and chat template come from the file's own header. A file that is not GGUF, is cut short, or is
// over the size limit is refused with that reason. Format: github.com/ggml-org/ggml docs/gguf.md.
import copy from '../copy.json';

const M = copy.models;
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

export type GgufMeta = {
  name: string | null; architecture: string | null; contextLength: number | null; chatTemplate: string | null;
  fileType: number | null; tensorCount: number; requiredBytes: number;
};
export type GgufCode = 'not_gguf' | 'truncated' | 'too_large' | 'unsupported' | 'need_more';
export type GgufResult = { ok: true; meta: GgufMeta } | { ok: false; code: GgufCode; message: string; needed?: number };

/** "5.0 GB", "230 MB": sizes as people read them (powers of 1024). */
export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export function checkModelSize(size: number, maxBytes: number): { ok: true } | { ok: false; code: 'too_large' | 'not_gguf'; message: string } {
  if (!(size > 0)) return { ok: false, code: 'not_gguf', message: M.not_gguf };
  if (size > maxBytes) return { ok: false, code: 'too_large', message: fill(M.too_large, { size: formatBytes(size), limit: formatBytes(maxBytes) }) };
  return { ok: true };
}

// ggml tensor types: [elements per block, bytes per block] (ggml.h / ggml.c type traits)
const TYPE_SIZE: Record<number, [number, number]> = {
  0: [1, 4], 1: [1, 2], 2: [32, 18], 3: [32, 20], 6: [32, 22], 7: [32, 24], 8: [32, 34], 9: [32, 36],
  10: [256, 84], 11: [256, 110], 12: [256, 144], 13: [256, 176], 14: [256, 210], 15: [256, 292],
  16: [256, 66], 17: [256, 74], 18: [256, 98], 19: [256, 50], 20: [32, 18], 21: [256, 110], 22: [256, 82],
  23: [256, 136], 24: [1, 1], 25: [1, 2], 26: [1, 4], 27: [1, 8], 28: [1, 8], 29: [256, 56], 30: [1, 2],
  34: [256, 54], 35: [256, 66],
};
const SCALAR: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const MAX_COUNT = 1_000_000;

class OutOfData extends Error {}
class Bad extends Error { constructor(readonly code: GgufCode, message: string) { super(message); } }

/**
 * Parse the header of a GGUF file. `bytes` may be only the start of the file (`fileSize` is the
 * whole size); if the header runs past `bytes`, the result is `need_more` (or `truncated` when
 * `bytes` is the whole file).
 */
export function parseGguf(bytes: Uint8Array, fileSize: number, maxBytes: number): GgufResult {
  const size = checkModelSize(fileSize, maxBytes);
  if (!size.ok) return size;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const need = (n: number) => { if (pos + n > bytes.byteLength) throw new OutOfData(); };
  const u32 = () => { need(4); const v = dv.getUint32(pos, true); pos += 4; return v; };
  const u64 = () => { need(8); const v = dv.getBigUint64(pos, true); pos += 8; if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Bad('unsupported', 'a size field is too large'); return Number(v); };
  const str = () => { const n = u64(); if (n > fileSize) throw new Bad('not_gguf', M.not_gguf); need(n); const s = new TextDecoder().decode(bytes.subarray(pos, pos + n)); pos += n; return s; };
  const scalar = (t: number): number | string | boolean => {
    switch (t) {
      case 0: need(1); return dv.getUint8(pos++);
      case 1: need(1); return dv.getInt8(pos++);
      case 2: need(2); pos += 2; return dv.getUint16(pos - 2, true);
      case 3: need(2); pos += 2; return dv.getInt16(pos - 2, true);
      case 4: return u32();
      case 5: need(4); pos += 4; return dv.getInt32(pos - 4, true);
      case 6: need(4); pos += 4; return dv.getFloat32(pos - 4, true);
      case 7: need(1); return dv.getUint8(pos++) !== 0;
      case 8: return str();
      case 10: return u64();
      case 11: need(8); pos += 8; return Number(dv.getBigInt64(pos - 8, true));
      case 12: need(8); pos += 8; return dv.getFloat64(pos - 8, true);
      default: throw new Bad('not_gguf', M.not_gguf);
    }
  };
  try {
    if (bytes.byteLength < 4 && fileSize >= 4) throw new OutOfData();
    if (bytes[0] !== 0x47 || bytes[1] !== 0x47 || bytes[2] !== 0x55 || bytes[3] !== 0x46) return { ok: false, code: 'not_gguf', message: M.not_gguf };
    pos = 4;
    const version = u32();
    if (version !== 2 && version !== 3) return { ok: false, code: 'unsupported', message: fill(M.unsupported_file, { why: `version ${version}` }) };
    const tensorCount = u64();
    const kvCount = u64();
    if (tensorCount > MAX_COUNT || kvCount > MAX_COUNT) return { ok: false, code: 'unsupported', message: fill(M.unsupported_file, { why: 'the header counts are out of range' }) };
    const kv = new Map<string, number | string | boolean>();
    for (let i = 0; i < kvCount; i++) {
      const key = str();
      const t = u32();
      if (t === 9) {
        const et = u32();
        const n = u64();
        if (n > fileSize) throw new Bad('not_gguf', M.not_gguf);
        if (et === 8) for (let j = 0; j < n; j++) { const l = u64(); if (l > fileSize) throw new Bad('not_gguf', M.not_gguf); need(l); pos += l; }
        else if (SCALAR[et]) { need(n * SCALAR[et]); pos += n * SCALAR[et]; }
        else throw new Bad('not_gguf', M.not_gguf); // nested arrays are not used by GGUF models
      } else kv.set(key, scalar(t));
    }
    let end = 0;
    for (let i = 0; i < tensorCount; i++) {
      str();
      const nd = u32();
      if (nd > 8) throw new Bad('not_gguf', M.not_gguf);
      let elems = 1;
      for (let d = 0; d < nd; d++) elems *= u64();
      const type = u32();
      const offset = u64();
      const ts = TYPE_SIZE[type];
      end = Math.max(end, offset + (ts ? Math.ceil(elems / ts[0]) * ts[1] : 1));
    }
    const align = typeof kv.get('general.alignment') === 'number' ? (kv.get('general.alignment') as number) : 32;
    const dataStart = Math.ceil(pos / align) * align;
    const requiredBytes = dataStart + end;
    if (requiredBytes > fileSize) return { ok: false, code: 'truncated', needed: requiredBytes, message: fill(M.truncated, { size: formatBytes(fileSize), needed: formatBytes(requiredBytes) }) };
    const arch = typeof kv.get('general.architecture') === 'string' ? (kv.get('general.architecture') as string) : null;
    const ctx = arch ? kv.get(`${arch}.context_length`) : undefined;
    const tpl = kv.get('tokenizer.chat_template');
    return {
      ok: true,
      meta: {
        name: typeof kv.get('general.name') === 'string' ? (kv.get('general.name') as string) : null,
        architecture: arch, contextLength: typeof ctx === 'number' && ctx > 0 ? ctx : null,
        chatTemplate: typeof tpl === 'string' && tpl.length ? tpl : null,
        fileType: typeof kv.get('general.file_type') === 'number' ? (kv.get('general.file_type') as number) : null,
        tensorCount, requiredBytes,
      },
    };
  } catch (e) {
    if (e instanceof OutOfData) {
      return bytes.byteLength < fileSize
        ? { ok: false, code: 'need_more', message: M.checking }
        : { ok: false, code: 'truncated', message: fill(M.truncated, { size: formatBytes(fileSize), needed: 'more' }) };
    }
    if (e instanceof Bad) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}
