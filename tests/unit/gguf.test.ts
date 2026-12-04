// A12 (unit part) — reading a GGUF file the user brings: its metadata (name, architecture, context
// length, chat template) comes from the file itself; a file that is not GGUF, is cut short, or is
// larger than the limit is refused with that specific reason. Real pinned files are read too.
import { describe, it, expect } from 'vitest';
import { existsSync, openSync, readSync, closeSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseGguf, checkModelSize } from '../../src/models/gguf';

// ---- a minimal GGUF v3 writer (spec: github.com/ggml-org/ggml/blob/master/docs/gguf.md) ----
type KV = [string, 'u32' | 'str' | 'arr_str', number | string | string[]];
function gguf(kvs: KV[], tensors: { name: string; dims: number[]; type: number; offset: number }[], dataBytes: number, align = 32): Uint8Array {
  const parts: number[] = [];
  const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(...b); };
  const u64 = (v: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); parts.push(...b); };
  const str = (s: string) => { const b = Buffer.from(s, 'utf8'); u64(b.length); parts.push(...b); };
  parts.push(...Buffer.from('GGUF')); u32(3); u64(tensors.length); u64(kvs.length);
  for (const [k, t, v] of kvs) {
    str(k);
    if (t === 'u32') { u32(4); u32(v as number); } else if (t === 'str') { u32(8); str(v as string); } else { u32(9); u32(8); u64((v as string[]).length); for (const s of v as string[]) str(s); }
  }
  for (const t of tensors) { str(t.name); u32(t.dims.length); for (const d of t.dims) u64(d); u32(t.type); u64(t.offset); }
  while (parts.length % align) parts.push(0);
  return new Uint8Array([...parts, ...new Array(dataBytes).fill(1)]);
}
const META: KV[] = [['general.architecture', 'str', 'llama'], ['general.name', 'str', 'Tiny Test'], ['llama.context_length', 'u32', 4096], ['tokenizer.chat_template', 'str', '{{ messages }}'], ['tokenizer.ggml.tokens', 'arr_str', ['a', 'b']]];
// two F32 tensors: 8 floats (32 B) at 0 and 16 floats (64 B) at 32 -> 96 data bytes
const TENSORS = [{ name: 'a', dims: [8], type: 0, offset: 0 }, { name: 'b', dims: [4, 4], type: 0, offset: 32 }];
const LIMIT = 4 * 1024 ** 3;

describe('A12 GGUF metadata and refusals', () => {
  it('reads name, architecture, context length, chat template and the bytes the tensors need', () => {
    const f = gguf(META, TENSORS, 96);
    const r = parseGguf(f, f.length, LIMIT);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.meta).toMatchObject({ name: 'Tiny Test', architecture: 'llama', contextLength: 4096, chatTemplate: '{{ messages }}', tensorCount: 2 });
      expect(r.meta.requiredBytes).toBe(f.length);
    }
  });

  it('a model without a chat template or context length still parses; those fields are null', () => {
    const f = gguf([['general.architecture', 'str', 'llama']], TENSORS, 96);
    const r = parseGguf(f, f.length, LIMIT);
    expect(r.ok && r.meta.chatTemplate).toBeNull();
    expect(r.ok && r.meta.contextLength).toBeNull();
  });

  it('refuses a file that is not GGUF', () => {
    const txt = new TextEncoder().encode('<!doctype html><html>404 not found</html>');
    const r = parseGguf(txt, txt.length, LIMIT);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('not_gguf');
  });

  it('refuses a file cut short inside its tensor data, and one cut inside its header', () => {
    const f = gguf(META, TENSORS, 96);
    const cut = f.slice(0, f.length - 10);
    const r = parseGguf(cut, cut.length, LIMIT);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.code).toBe('truncated'); expect(r.needed).toBe(f.length); }
    const head = f.slice(0, 40);
    const r2 = parseGguf(head, head.length, LIMIT);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.code).toBe('truncated');
  });

  it('refuses a file larger than the limit before reading it', () => {
    expect(checkModelSize(5 * 1024 ** 3, LIMIT)).toMatchObject({ ok: false, code: 'too_large' });
    expect(checkModelSize(0, LIMIT)).toMatchObject({ ok: false, code: 'not_gguf' });
    expect(checkModelSize(300e6, LIMIT)).toEqual({ ok: true });
    const f = gguf(META, TENSORS, 96);
    expect(parseGguf(f, f.length, 50)).toMatchObject({ ok: false, code: 'too_large' });
  });

  it('refuses an unsupported GGUF version and an absurd count instead of reading past the header', () => {
    const f = gguf(META, TENSORS, 96);
    const v9 = f.slice(); v9[4] = 9;
    expect(parseGguf(v9, v9.length, LIMIT)).toMatchObject({ ok: false, code: 'unsupported' });
    const huge = f.slice(); new DataView(huge.buffer).setBigUint64(16, 1n << 40n, true); // kv count
    expect(parseGguf(huge, huge.length, LIMIT).ok).toBe(false);
  });

  // the real pinned files fetched by scripts/setup.sh
  const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; file: string; ci: boolean }[] };
  for (const m of manifest.models.filter((x) => x.ci)) {
    const p = path.join('.cache/models', m.file);
    it.runIf(existsSync(p))(`reads the real pinned ${m.id}: metadata present and the tensors account for the whole file`, () => {
      const size = statSync(p).size;
      const head = Buffer.alloc(Math.min(size, 16 * 1024 * 1024));
      const fd = openSync(p, 'r'); readSync(fd, head, 0, head.length, 0); closeSync(fd);
      const r = parseGguf(new Uint8Array(head), size, LIMIT);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      expect(r.meta.architecture).toBeTruthy();
      expect(r.meta.contextLength).toBeGreaterThan(0);
      expect(r.meta.requiredBytes).toBeLessThanOrEqual(size);
      expect(size - r.meta.requiredBytes).toBeLessThan(64);
      if (m.id === 'smollm2-360m') { expect(r.meta.chatTemplate).toContain('<|im_start|>'); expect(r.meta.contextLength).toBe(8192); }
    });
  }
});
