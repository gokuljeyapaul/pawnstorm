// Copied unchanged (except this line and the import path) from gambit@b1b713d, gambit/engine/ts/fast-threads.ts.
// gambit engine, threads (docs/ENGINE.md, "Threads"): Lazy SMP for the E4 search. The main thread runs
// its search with its node budget as usual; helper threads (fast-worker.ts) search the same position
// at the same time and share one transposition table, so the main search finds more of its tree
// already searched and goes deeper in the same time. The main thread alone picks the move.
//
// For play, not for benchmarks: which helper writes which entry first depends on timing, so games
// are no longer exactly repeatable. Benchmarks keep one thread and a node budget. MIT.
import type { Player } from '../types';
import { Board, Search4, SharedTable, WasmNet, Weights, historyHashes, type SearchExt } from './fast-engine';
import type { FromHelper, ToHelper } from './fast-worker';

/** the part of a Web Worker or a Node worker_threads Worker that the pool uses */
export interface WorkerLike {
  postMessage(m: ToHelper): void;
  onMessage(cb: (m: FromHelper) => void): void;
  terminate(): void;
}

export class ThreadPool {
  readonly table = SharedTable.create();
  private stopBuf = new SharedArrayBuffer(4);
  private stop = new Int32Array(this.stopBuf);
  private helpers: WorkerLike[] = [];
  private waiting = new Map<number, (m: FromHelper) => void>();
  private seq = 0;
  private constructor() {}

  /** start `threads - 1` helpers (the caller's thread is the first); `ext`: the helpers' search additions, as the main search's */
  static async create(net: ArrayBuffer, threads: number, spawn: () => WorkerLike, ext?: SearchExt): Promise<ThreadPool> {
    const pool = new ThreadPool();
    await Promise.all(Array.from({ length: Math.max(0, threads - 1) }, (_, i) => new Promise<void>((resolve) => {
      const h = spawn();
      h.onMessage((m) => {
        if (m.type === 'ready') resolve();
        else pool.waiting.get(m.seq * 64 + i)?.(m);
      });
      h.postMessage({ type: 'init', net: net.slice(0), table: pool.table.buffers, stop: pool.stopBuf, id: i + 1, ext });
      pool.helpers.push(h);
    })));
    return pool;
  }

  get threads() { return this.helpers.length + 1; }

  /** search with the main thread's `s4` (built on this pool's table) while the helpers search too */
  async best(s4: Search4, bd: Board, fen: string, history: number[]) {
    const seq = ++this.seq;
    Atomics.store(this.stop, 0, 0);
    const done = this.helpers.map((h, i) => new Promise<FromHelper>((resolve) => {
      this.waiting.set(seq * 64 + i, resolve);
      h.postMessage({ type: 'search', fen, history, seq });
    }));
    const r = s4.best(bd, history);
    Atomics.store(this.stop, 0, 1);
    const helpers = await Promise.all(done);
    for (let i = 0; i < this.helpers.length; i++) this.waiting.delete(seq * 64 + i);
    const helperNodes = helpers.reduce((a, m) => a + (m.type === 'done' ? m.nodes : 0), 0);
    return { ...r, helperNodes };
  }

  close() { for (const h of this.helpers) h.terminate(); this.helpers = []; }
}

/** an arena player: the E4 search on N3/N4 with `threads` threads; the main thread searches `nodes` */
export function makeThreadedEnginePlayer(netBuf: ArrayBuffer, id: string, opts: { nodes: number; threads: number; netFile: string; netSha256?: string; spawn: () => WorkerLike }): Player {
  const net = new Weights(netBuf);
  const ready = (async () => {
    const wn = await WasmNet.create(net);
    const pool = await ThreadPool.create(netBuf, opts.threads, opts.spawn);
    const s4 = new Search4((b) => b.cp(), opts.nodes, 8, 64, { table: pool.table }); // one per game, like e4:
    return { wn, pool, s4 };
  })();
  return {
    id: `e4t${opts.threads}:${id}`,
    kind: 'ladder',
    metadata: () => ({ bot: id, bot_description: `gambit engine (E4 search, ${opts.threads} threads, Lazy SMP; not exactly repeatable): ${net.n4 ? 'N4' : `${net.h}-unit`} network, ${opts.nodes} nodes per move on the main thread`, engine_nodes: opts.nodes, engine_threads: opts.threads, engine_net: opts.netFile, engine_net_sha256: opts.netSha256 }),
    async propose(ctx) {
      const t0 = Date.now();
      const { wn, pool, s4 } = await ready;
      const r = await pool.best(s4, new Board(ctx.fen, net, wn), ctx.fen, historyHashes(ctx.uciHistory));
      const san = ctx.legal.find((l) => l.uci === r.uci)?.san;
      if (!san) throw new Error(`gambit engine produced a move the rules reject: ${r.uci}`);
      return { san, reason: `depth ${r.depth}, score ${Math.round(r.score)}, ${r.nodes} + ${r.helperNodes} helper nodes`, latencyMs: Date.now() - t0 };
    },
  };
}

/** Node (bench): helpers as worker_threads running fast-worker.ts through tsx */
export async function nodeSpawner(workerFile: string): Promise<() => WorkerLike> {
  const { Worker } = await import(/* @vite-ignore */ 'node:worker_threads');
  return () => {
    const wk = new Worker(workerFile, { execArgv: ['--import', 'tsx'] });
    // keep Node alive only while a helper's answer is awaited, so the arena exits when its games end
    return {
      postMessage: (m) => { wk.ref(); wk.postMessage(m); },
      onMessage: (cb) => { wk.on('message', (m: FromHelper) => { wk.unref(); cb(m); }); },
      terminate: () => { void wk.terminate(); },
    };
  };
}
