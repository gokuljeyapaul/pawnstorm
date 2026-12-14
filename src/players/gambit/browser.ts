// Loads the built-in engine in the browser: the network is a file of the build (so the service worker
// keeps it for offline use), checked against its pinned size and sha256, then handed to a worker.
import netUrl from './gambit-g15-xxl.bin?url';
import { makeEnginePlayer, type AskMove, type EngineEval, type EngineMove } from './engine';
import { checkNetwork, type Budget } from './pin';
import type { Player } from '../types';

type Ask = { move: AskMove; evaluate: (fen: string, uciHistory: string[]) => Promise<EngineEval> };
let loaded: Promise<Ask> | null = null;

async function start(damaged: string): Promise<Ask> {
  const res = await fetch(netUrl);
  if (!res.ok) throw new Error(`engine network: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  await checkNetwork(buf, damaged);
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { ok: (m: never) => void; fail: (e: Error) => void }>();
  let ready!: () => void; let broken!: (e: Error) => void;
  const up = new Promise<void>((a, b) => { ready = a; broken = b; });
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === 'ready') ready();
    else if (m.type === 'move') { waiting.get(m.id)?.ok(m.move as never); waiting.delete(m.id); }
    else if (m.type === 'eval') { waiting.get(m.id)?.ok(m.eval as never); waiting.delete(m.id); }
    else if (m.type === 'error') {
      const err = new Error(m.message);
      if (m.id === undefined) broken(err); else { waiting.get(m.id)?.fail(err); waiting.delete(m.id); }
    }
  };
  worker.onerror = (e) => { const err = new Error(e.message || 'engine worker failed'); broken(err); for (const w of waiting.values()) w.fail(err); waiting.clear(); };
  worker.postMessage({ type: 'init', buf }, [buf]);
  await up;
  let id = 0;
  const ask = <T>(msg: Record<string, unknown>) => new Promise<T>((ok, fail) => {
    const n = ++id;
    waiting.set(n, { ok: ok as (m: never) => void, fail });
    worker.postMessage({ ...msg, id: n });
  });
  return {
    move: (game, ctx, budget) => ask<EngineMove>({ type: 'move', game, fen: ctx.fen, uciHistory: ctx.uciHistory, budget }),
    evaluate: (fen, uciHistory) => ask<EngineEval>({ type: 'eval', fen, uciHistory }),
  };
}

/** One worker for the page, started on first use; a failed start is retried on the next use. */
export async function loadEngine(damaged: string): Promise<(budget: Budget) => Player> {
  if (!loaded) { loaded = start(damaged); loaded.catch(() => { loaded = null; }); }
  const a = await loaded;
  return (budget) => makeEnginePlayer(a.move, budget);
}

/** "who's ahead": the same worker evaluates positions; fails (rejects) if the engine cannot start */
export async function loadEvaluator(damaged: string): Promise<(fen: string, uciHistory: string[]) => Promise<EngineEval>> {
  if (!loaded) { loaded = start(damaged); loaded.catch(() => { loaded = null; }); }
  return (await loaded).evaluate;
}
