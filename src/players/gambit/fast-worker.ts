// Copied unchanged (except this line and the import path) from gambit@b1b713d, gambit/engine/ts/fast-worker.ts.
// gambit engine, threads (docs/ENGINE.md, "Threads"): a helper thread of a Lazy SMP search. It searches
// the same position as the main thread, sharing the main thread's transposition table, until the
// main thread raises the stop flag; the main thread alone picks the move. Runs as a Web Worker in the
// browser or a worker_threads worker in Node. MIT, like the rest of gambit.
import { Board, Search4, SharedTable, WasmNet, Weights, type SearchExt } from './fast-engine';

export type ToHelper =
  | { type: 'init'; net: ArrayBuffer; table: SharedArrayBuffer[]; stop: SharedArrayBuffer; id: number; ext?: SearchExt }
  | { type: 'search'; fen: string; history: number[]; seq: number };
export type FromHelper = { type: 'ready' } | { type: 'done'; seq: number; nodes: number; depth: number };

let w: Weights | null = null;
let wn: WasmNet | null = null;
let s4: Search4 | null = null;

async function handle(msg: ToHelper, reply: (m: FromHelper) => void) {
  if (msg.type === 'init') {
    w = new Weights(msg.net);
    wn = await WasmNet.create(w);
    // helpers alternate their starting depth so they do not all search the same tree in step
    s4 = new Search4((b) => b.cp(), Infinity, 8, 64, { table: new SharedTable(msg.table), stop: new Int32Array(msg.stop), depthOffset: msg.id % 2, ext: msg.ext });
    reply({ type: 'ready' });
    return;
  }
  const r = s4!.best(new Board(msg.fen, w, wn), msg.history);
  reply({ type: 'done', seq: msg.seq, nodes: s4!.nodes, depth: r.depth });
}

// wire up to whichever host runs this file
const g = globalThis as unknown as { WorkerGlobalScope?: unknown; postMessage?: (m: unknown) => void; onmessage?: unknown };
if (typeof g.WorkerGlobalScope !== 'undefined') {
  g.onmessage = (e: MessageEvent<ToHelper>) => { void handle(e.data, (m) => g.postMessage!(m)); };
} else {
  // no top-level await: browser bundlers build workers in formats without it
  void import(/* @vite-ignore */ 'node:worker_threads').then((wt) => {
    const port = wt.parentPort;
    if (port) port.on('message', (m: ToHelper) => { void handle(m, (r) => port.postMessage(r)); });
  });
}
