// Result store (UC08): every finished or stopped benchmark on this device, in IndexedDB (in memory
// where there is none). Nothing leaves the device unless the user exports it.
import type { BenchResult } from './export';

const DB = 'pawnstorm-results';
const STORE = 'results';
const memory = new Map<string, string>();
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function open(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()!;
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = f(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}

export async function saveResult(r: BenchResult): Promise<void> {
  if (typeof indexedDB === 'undefined') { memory.set(r.id, JSON.stringify(r)); return; }
  await tx('readwrite', (s) => s.put(clone(r)));
}
export async function listResults(): Promise<BenchResult[]> {
  const all = typeof indexedDB === 'undefined' ? [...memory.values()].map((v) => JSON.parse(v) as BenchResult) : await tx('readonly', (s) => s.getAll() as IDBRequest<BenchResult[]>);
  return all.sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0));
}
export async function getResult(id: string): Promise<BenchResult | null> {
  if (typeof indexedDB === 'undefined') { const v = memory.get(id); return v ? (JSON.parse(v) as BenchResult) : null; }
  return (await tx('readonly', (s) => s.get(id) as IDBRequest<BenchResult | undefined>)) ?? null;
}
export async function deleteResult(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') { memory.delete(id); return; }
  await tx('readwrite', (s) => s.delete(id));
}
