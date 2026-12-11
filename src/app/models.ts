// Loading a bundled preset in the app: download its pinned file from Hugging Face once, check the
// sha256 before anything runs, keep it in this browser's Cache Storage, and load it on the CPU.
// One runtime per preset per page: a model playing itself is downloaded and loaded once.
import { supportsChessTokens } from '../players/chess-tokens';
import { getPreset, presetUrl, type Preset } from '../players/preset';
import { WllamaRuntime } from '../runtimes/wllama';

export const MODEL_CACHE = 'pawnstorm-models-v1';
const CHUNK = 32 * 1024 * 1024;
export type LoadProgress = { phase: 'download' | 'verify' | 'load'; loaded: number; total: number };
export class ModelLoadError extends Error {
  constructor(readonly code: 'unknown' | 'http' | 'checksum' | 'protocol' | 'load' | 'out_of_memory' | 'engine_file', message: string) { super(message); }
}

const loaded = new Map<string, Promise<{ preset: Preset; runtime: WllamaRuntime }>>();

export function loadPreset(id: string, onProgress?: (p: LoadProgress) => void) {
  let p = loaded.get(id);
  if (!p) {
    p = doLoad(id, onProgress);
    loaded.set(id, p);
    p.catch(() => loaded.delete(id));
  }
  return p;
}

/** the browser ran out of memory for the model (allocation failed, or the runtime's heap could not grow) */
export function isOutOfMemory(e: unknown): boolean {
  return /out of memory|array buffer allocation failed|cannot allocate|memory access out of bounds|failed to grow|could not allocate|\bOOM\b/i.test(String((e as Error)?.message ?? e));
}

async function doLoad(id: string, onProgress?: (p: LoadProgress) => void) {
  const preset = getPreset(id);
  if (!preset) throw new ModelLoadError('unknown', `unknown preset ${id}`);
  let bytes: Awaited<ReturnType<typeof fetchVerified>>;
  try { bytes = await fetchVerified(preset, onProgress); } catch (e) {
    if (isOutOfMemory(e)) throw new ModelLoadError('out_of_memory', String((e as Error)?.message ?? e));
    throw e;
  }
  onProgress?.({ phase: 'load', loaded: 0, total: 1 });
  let runtime: WllamaRuntime;
  try {
    runtime = await WllamaRuntime.fromBlob(new Blob([bytes]), { nCtx: preset.profile.contextLength, seed: preset.profile.sampling.seed, chatTemplateKwargs: preset.profile.chatTemplateKwargs });
  } catch (e) {
    throw new ModelLoadError(isOutOfMemory(e) ? 'out_of_memory' : 'load', String((e as Error)?.message ?? e));
  }
  if (preset.profile.protocol === 'chess-tokens' && !(await supportsChessTokens(runtime))) {
    await runtime.unload();
    throw new ModelLoadError('protocol', `${id}: the file does not have the chess-token vocabulary`);
  }
  return { preset, runtime };
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function openCache(): Promise<Cache | null> {
  try { return 'caches' in self ? await caches.open(MODEL_CACHE) : null; } catch { return null; }
}

/** The file's bytes, only if they match the pinned sha256; a cached copy is checked again before use. */
async function fetchVerified(p: Preset, onProgress?: (x: LoadProgress) => void): Promise<ArrayBuffer> {
  const url = presetUrl(p.file);
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) {
    const buf = await hit.arrayBuffer();
    onProgress?.({ phase: 'verify', loaded: buf.byteLength, total: buf.byteLength });
    if ((await sha256Hex(buf)) === p.file.sha256) return buf;
    await cache!.delete(url); // a damaged cached copy is thrown away and downloaded again
  }
  // Range requests of CHUNK bytes: steady progress, and no single huge response in flight
  const size = p.file.size;
  const out = new Uint8Array(size);
  let n = 0;
  while (n < size) {
    const end = Math.min(size, n + CHUNK) - 1;
    let res: Response;
    try { res = await fetch(url, { mode: 'cors', credentials: 'omit', headers: { Range: `bytes=${n}-${end}` } }); } catch (e) { throw new ModelLoadError('http', `download failed: ${String(e)}`); }
    if (res.status === 200 && n === 0 && res.body) { n = await readAll(res.body, out, (k) => onProgress?.({ phase: 'download', loaded: k, total: size })); break; } // host ignored Range
    if (res.status !== 206) throw new ModelLoadError('http', `download failed: HTTP ${res.status}`);
    const part = new Uint8Array(await res.arrayBuffer());
    if (part.byteLength !== end - n + 1) throw new ModelLoadError('checksum', 'the download does not match the pinned file size');
    out.set(part, n);
    n += part.byteLength;
    onProgress?.({ phase: 'download', loaded: n, total: size });
  }
  const buf = out.buffer.slice(0, n);
  onProgress?.({ phase: 'verify', loaded: n, total: n });
  if (n !== p.file.size || (await sha256Hex(buf)) !== p.file.sha256) throw new ModelLoadError('checksum', 'the download does not match its pinned checksum');
  try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream', 'x-sha256': p.file.sha256 } })); } catch { /* storage full: play from memory */ }
  return buf;
}

async function readAll(body: ReadableStream<Uint8Array>, out: Uint8Array, progress: (n: number) => void): Promise<number> {
  const reader = body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return n;
    if (n + value.byteLength > out.byteLength) throw new ModelLoadError('checksum', 'the download is larger than the pinned file');
    out.set(value, n);
    n += value.byteLength;
    progress(n);
  }
}

/** Whether this preset's file is kept in this browser. */
export async function isPresetCached(id: string): Promise<boolean> {
  const p = getPreset(id);
  const cache = await openCache();
  return !!(p && cache && (await cache.match(presetUrl(p.file))));
}

/** Remove one downloaded preset file from this browser (and unload it); nothing else is touched. */
export async function deletePresetDownload(id: string): Promise<void> {
  const p = getPreset(id);
  if (!p) return;
  const running = loaded.get(id);
  loaded.delete(id);
  try { await (await running)?.runtime.unload(); } catch { /* it never loaded */ }
  await (await openCache())?.delete(presetUrl(p.file));
}
