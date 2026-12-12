// Loads the built-in engine in the browser: the network is a file of the build (so the service worker
// keeps it for offline use), checked against its pinned size and sha256, then handed to a worker.
import netUrl from './gambit-n4r2.bin?url';
import { makeEnginePlayer, type AskMove, type EngineMove } from './engine';
import { checkNetwork, type Budget } from './pin';
import type { Player } from '../types';

let loaded: Promise<AskMove> | null = null;

async function start(damaged: string): Promise<AskMove> {
  const res = await fetch(netUrl);
  if (!res.ok) throw new Error(`engine network: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  await checkNetwork(buf, damaged);
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { ok: (m: EngineMove) => void; fail: (e: Error) => void }>();
  let ready!: () => void; let broken!: (e: Error) => void;
  const up = new Promise<void>((a, b) => { ready = a; broken = b; });
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === 'ready') ready();
    else if (m.type === 'move') { waiting.get(m.id)?.ok(m.move); waiting.delete(m.id); }
    else if (m.type === 'error') {
      const err = new Error(m.message);
      if (m.id === undefined) broken(err); else { waiting.get(m.id)?.fail(err); waiting.delete(m.id); }
    }
  };
  worker.onerror = (e) => { const err = new Error(e.message || 'engine worker failed'); broken(err); for (const w of waiting.values()) w.fail(err); waiting.clear(); };
  worker.postMessage({ type: 'init', buf }, [buf]);
  await up;
  let id = 0;
  return (game, ctx, budget) => new Promise<EngineMove>((ok, fail) => {
    const n = ++id;
    waiting.set(n, { ok, fail });
    worker.postMessage({ type: 'move', id: n, game, fen: ctx.fen, uciHistory: ctx.uciHistory, budget });
  });
}

/** One worker for the page, started on first use; a failed start is retried on the next use. */
export async function loadEngine(damaged: string): Promise<(budget: Budget) => Player> {
  if (!loaded) { loaded = start(damaged); loaded.catch(() => { loaded = null; }); }
  const ask = await loaded;
  return (budget) => makeEnginePlayer(ask, budget);
}
