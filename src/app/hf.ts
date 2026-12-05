// Downloading a GGUF file from a Hugging Face link the user pasted (D4 b), straight into the
// browser. Only huggingface.co file links are accepted. A small first request checks that it is a
// GGUF file and reads its total size, so a page that is not a model, or a model over the size
// limit, is refused before the rest is downloaded.
import copy from '../copy.json';
import { checkModelSize } from '../models/gguf';

const M = copy.models;
const PROBE = 1024 * 1024;
const CHUNK = 32 * 1024 * 1024;

export class AddModelError extends Error { constructor(readonly code: string, message: string) { super(message); } }

/** A huggingface.co file link (…/resolve/<rev>/….gguf; a …/blob/… page link is accepted too). */
export function parseHfLink(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || (u.hostname !== 'huggingface.co' && u.hostname !== 'hf.co')) return null;
  const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/(resolve|blob)\/([^/]+)\/(.+\.gguf)$/i);
  if (!m) return null;
  return `https://huggingface.co/${m[1]}/${m[2]}/resolve/${m[4]}/${m[5]}`;
}

/** an HTTP failure in words; the status itself goes to the console only */
const whyStatus = (status: number) => { console.warn('[pawnstorm] download HTTP', status); return status === 401 || status === 403 || status === 404 ? M.why_missing : M.why_server; };

const isGguf = (b: Uint8Array) => b.length >= 4 && b[0] === 0x47 && b[1] === 0x47 && b[2] === 0x55 && b[3] === 0x46;

export async function downloadHf(url: string, maxBytes: number, onProgress: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const get = async (start: number, end: number) => {
    try { return await fetch(url, { mode: 'cors', credentials: 'omit', headers: { Range: `bytes=${start}-${end}` } }); } catch (e) { console.warn('[pawnstorm]', e); throw new AddModelError('download', M.download_failed.replace('{why}', M.why_network)); }
  };
  const first = await get(0, PROBE - 1);
  if (first.status !== 206 && first.status !== 200) throw new AddModelError('download', M.download_failed.replace('{why}', whyStatus(first.status)));
  if (first.status === 200) {
    // the host ignored the Range header: check the start, then read the rest within the limit
    const len = Number(first.headers.get('content-length') ?? 0);
    if (len) { const s = checkModelSize(len, maxBytes); if (!s.ok) throw new AddModelError(s.code, s.message); }
    const reader = first.body!.getReader();
    const parts: Uint8Array[] = []; let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); n += value.length;
      if (parts.length === 1 && value.length >= 4 && !isGguf(value)) { await reader.cancel(); throw new AddModelError('not_gguf', M.not_gguf); }
      if (n > maxBytes) { await reader.cancel(); const s = checkModelSize(n, maxBytes); throw new AddModelError('too_large', s.ok ? M.too_large : s.message); }
      onProgress(n, len || n);
    }
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    if (!isGguf(out)) throw new AddModelError('not_gguf', M.not_gguf);
    return out;
  }
  const total = Number(first.headers.get('content-range')?.match(/\/(\d+)$/)?.[1] ?? NaN);
  const head = new Uint8Array(await first.arrayBuffer());
  if (!isGguf(head)) throw new AddModelError('not_gguf', M.not_gguf);
  if (!Number.isFinite(total)) throw new AddModelError('download', M.download_failed.replace('{why}', M.why_size));
  const size = checkModelSize(total, maxBytes);
  if (!size.ok) throw new AddModelError(size.code, size.message);
  const out = new Uint8Array(total);
  out.set(head.subarray(0, Math.min(head.length, total)), 0);
  let n = Math.min(head.length, total);
  onProgress(n, total);
  while (n < total) {
    const end = Math.min(total, n + CHUNK) - 1;
    const res = await get(n, end);
    if (res.status !== 206) throw new AddModelError('download', M.download_failed.replace('{why}', whyStatus(res.status)));
    const part = new Uint8Array(await res.arrayBuffer());
    if (part.length !== end - n + 1) throw new AddModelError('download', M.download_failed.replace('{why}', M.why_part));
    out.set(part, n);
    n += part.length;
    onProgress(n, total);
  }
  return out;
}
