// Models the user added (D4 b–d): their profiles live in this browser's localStorage, their files
// in the origin-private file system, named by sha256. A file is hashed again before it is loaded;
// a missing or changed file fails closed. User models are labelled unverified (no benchmark here yet).
import copy from '../copy.json';
import { validateProfile, type ModelProfile } from '../models/profile';
import { EndpointRuntime } from '../models/endpoint';
import { WllamaRuntime } from '../runtimes/wllama';
import type { Runtime } from '../runtimes/types';

const KEY = 'pawnstorm-user-models-v1';
export const USER_PREFIX = 'user:';

export function listUserModels(): ModelProfile[] {
  let raw: unknown;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  // a stored profile that no longer validates is left out, never repaired silently
  return raw.map((p) => validateProfile(p)).filter((r) => r.ok).map((r) => (r as { profile: ModelProfile }).profile);
}
export const getUserModel = (id: string) => listUserModels().find((p) => p.id === id) ?? null;

function writeAll(list: ModelProfile[]) { localStorage.setItem(KEY, JSON.stringify(list)); }

/** A free id from a name: "SmolLM2 from a link" -> "smollm2-from-a-link" (-2, -3… if taken). */
export function newId(name: string): string {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'model').slice(0, 48);
  const taken = new Set(listUserModels().map((p) => p.id));
  let id = base; let n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

async function filesDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('models', { create: true });
}

export class StorageFullError extends Error {}

/** Saves the profile (and its file, for Hugging Face and local-file models). */
export async function saveUserModel(profile: ModelProfile, bytes?: Blob): Promise<void> {
  const r = validateProfile(profile);
  if (!r.ok) throw new Error(r.errors.join('; '));
  const src = profile.source;
  if ((src.type === 'hf' || src.type === 'file') && bytes) {
    try {
      const fh = await (await filesDir()).getFileHandle(`${src.sha256}.gguf`, { create: true });
      const w = await fh.createWritable();
      await w.write(bytes);
      await w.close();
    } catch (e) {
      if ((e as DOMException)?.name === 'QuotaExceededError') throw new StorageFullError(copy.models.storage_full);
      throw e;
    }
  }
  writeAll([...listUserModels().filter((p) => p.id !== profile.id), profile]);
}

export async function removeUserModel(id: string): Promise<void> {
  const p = getUserModel(id);
  const rest = listUserModels().filter((x) => x.id !== id);
  writeAll(rest);
  if (p && (p.source.type === 'hf' || p.source.type === 'file')) {
    const sha = p.source.sha256;
    if (!rest.some((x) => (x.source.type === 'hf' || x.source.type === 'file') && x.source.sha256 === sha)) {
      try { await (await filesDir()).removeEntry(`${sha}.gguf`); } catch { /* already gone */ }
    }
  }
  loaded.delete(id);
}

export async function sha256Hex(buf: BufferSource): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class UserModelError extends Error {}

const loaded = new Map<string, Promise<{ profile: ModelProfile; runtime: Runtime }>>();

/** Load a user model once per page (a model playing itself is loaded once). */
export function loadUserModel(id: string, onPhase?: (phase: 'verify' | 'load') => void) {
  let p = loaded.get(id);
  if (!p) {
    p = doLoad(id, onPhase);
    loaded.set(id, p);
    p.catch(() => loaded.delete(id));
  }
  return p;
}

async function doLoad(id: string, onPhase?: (phase: 'verify' | 'load') => void): Promise<{ profile: ModelProfile; runtime: Runtime }> {
  const profile = getUserModel(id);
  if (!profile) throw new UserModelError(`unknown model ${id}`);
  const src = profile.source;
  if (src.type === 'endpoint') {
    onPhase?.('load');
    return { profile, runtime: await EndpointRuntime.connect(src.url, { model: src.model, contextLength: profile.contextLength }) };
  }
  if (src.type !== 'hf' && src.type !== 'file') throw new UserModelError(`unsupported source for ${id}`);
  onPhase?.('verify');
  let file: File;
  try { file = await (await (await filesDir()).getFileHandle(`${src.sha256}.gguf`)).getFile(); } catch { throw new UserModelError(copy.models.missing_file); }
  const buf = await file.arrayBuffer();
  if (buf.byteLength !== src.size || (await sha256Hex(buf)) !== src.sha256) throw new UserModelError(copy.game.checksum);
  onPhase?.('load');
  const runtime = await WllamaRuntime.fromBlob(new Blob([buf]), {
    nCtx: profile.contextLength, seed: profile.sampling.seed,
    chatTemplate: profile.chatTemplate === 'gguf' ? undefined : profile.chatTemplate,
  });
  return { profile, runtime };
}
