// "Clear all data" (D8, A25): everything this site keeps in this browser goes — Cache Storage (the
// app shell and, unless kept, downloaded preset models), IndexedDB (saved games and benchmark
// results), the origin private file system (your own model files), local and session storage
// (your model profiles and settings) — and the service worker is unregistered, so the next load
// behaves like a fresh install. Nothing is sent anywhere.
import { MODEL_CACHE } from './models';

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export async function clearAllData(keepModels: boolean): Promise<void> {
  if ('caches' in self) for (const k of await caches.keys()) if (!(keepModels && k === MODEL_CACHE)) await caches.delete(k);
  if (typeof indexedDB !== 'undefined') for (const db of await indexedDB.databases()) if (db.name) await deleteDb(db.name);
  try {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    for (const name of names) await root.removeEntry(name, { recursive: true });
  } catch { /* no private file system in this browser */ }
  localStorage.clear();
  sessionStorage.clear();
  if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
}
