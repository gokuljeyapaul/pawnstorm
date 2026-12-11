// Web Worker for the built-in engine (engine.ts): the search runs here so the page stays responsive.
// Messages: { type: 'init', buf } -> { type: 'ready' } | { type: 'error', message };
//           { type: 'move', id, game, fen, uciHistory, nodes } -> { type: 'move', id, move } | { type: 'error', id, message }
import { EngineCore } from './engine';

let core: Promise<EngineCore> | null = null;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      core = EngineCore.create(m.buf as ArrayBuffer);
      await core;
      post({ type: 'ready' });
    } else if (m.type === 'move') {
      const c = await core!;
      post({ type: 'move', id: m.id, move: c.move(m.game, m.fen, m.uciHistory, m.nodes) });
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err as Error)?.message ?? err) });
  }
};
