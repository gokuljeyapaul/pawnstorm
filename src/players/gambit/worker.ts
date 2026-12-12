// Web Worker for the built-in engine (engine.ts): the search runs here so the page stays responsive.
// Messages: { type: 'init', buf } -> { type: 'ready' } | { type: 'error', message };
//           { type: 'move', id, game, fen, uciHistory, budget } -> { type: 'move', id, move } | { type: 'error', id, message }
//           { type: 'eval', id, fen, uciHistory } -> { type: 'eval', id, eval } | { type: 'error', id, message }
// Helper threads (level max) are workers this worker starts (fast-worker.ts), sharing its table.
import { EngineCore } from './engine';
import type { WorkerLike } from './fast-threads';

const spawn = (): WorkerLike => {
  const w = new Worker(new URL('./fast-worker.ts', import.meta.url), { type: 'module' });
  return { postMessage: (m) => w.postMessage(m), onMessage: (cb) => { w.onmessage = (e) => cb(e.data); }, terminate: () => w.terminate() };
};

let core: Promise<EngineCore> | null = null;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      core = EngineCore.create(m.buf as ArrayBuffer, typeof SharedArrayBuffer === 'function' && crossOriginIsolated ? spawn : undefined);
      await core;
      post({ type: 'ready' });
    } else if (m.type === 'eval') {
      const c = await core!;
      post({ type: 'eval', id: m.id, eval: await c.evaluate(m.fen, m.uciHistory) });
    } else if (m.type === 'move') {
      const c = await core!;
      post({ type: 'move', id: m.id, move: await c.move(m.game, m.fen, m.uciHistory, m.budget) });
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err as Error)?.message ?? err) });
  }
};
