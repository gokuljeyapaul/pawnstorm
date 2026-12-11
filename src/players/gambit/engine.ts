// The built-in gambit engine (plan D17, A34): an alpha-beta search (S4) with a small evaluation
// network (N4, two points of view, 16-bit integer arithmetic in WebAssembly SIMD), written for the
// owner's gambit project (MIT) and copied in as `fast-engine.ts`. Its network ships with the app,
// pinned here by size and sha256 and checked before every load; a file that does not match is
// refused, never played. In the browser the search runs in a Web Worker (worker.ts) so the page
// stays responsive; the arena CLI and tests run the same core in-process.
import { Board, Search4, WasmNet, Weights, historyHashes } from './fast-engine';
import type { Player, TurnContext } from '../types';
import { GAMBIT } from './pin';

export { GAMBIT, ENGINE_SEAT, engineNodes, EngineFileError, checkNetwork } from './pin';

export interface EngineMove { uci: string; depth: number; score: number; nodes: number }

/** The engine itself: one network, and one search per game (its table carries over between moves). */
export class EngineCore {
  private games = new Map<number, Search4>();
  private constructor(private net: Weights, private wasm: WasmNet) {}
  static async create(buf: ArrayBuffer): Promise<EngineCore> {
    const net = new Weights(buf);
    return new EngineCore(net, await WasmNet.create(net));
  }
  move(game: number, fen: string, uciHistory: string[] | undefined, nodes: number): EngineMove {
    let s = this.games.get(game);
    if (!s) {
      s = new Search4((b) => b.cp(), nodes);
      this.games.set(game, s);
      // each search keeps a ~20 MB table: keep only the two most recent games (both seats of a watched game)
      for (const k of this.games.keys()) if (this.games.size > 2) this.games.delete(k);
    }
    const r = s.best(new Board(fen, this.net, this.wasm), historyHashes(uciHistory));
    return { uci: r.uci, depth: r.depth, score: r.score, nodes: r.nodes };
  }
}

export type AskMove = (game: number, ctx: TurnContext, nodes: number) => Promise<EngineMove>;

let nextGame = 1;

/** A player for one game. `ask` runs the search (in a worker in the browser, in-process in Node). */
export function makeEnginePlayer(ask: AskMove, nodes: number): Player {
  const game = nextGame++;
  return {
    id: GAMBIT.seat,
    kind: 'ladder', // a bot: plays the move it computes, no prompt and no retries
    metadata: () => ({
      bot: 'gambit',
      bot_description: `gambit engine: ${GAMBIT.search} alpha-beta search with the N4 evaluation network, ${nodes} positions per move, one thread`,
      engine_search: GAMBIT.search, engine_nodes: nodes, engine_threads: 1,
      engine_net: GAMBIT.network, engine_net_sha256: GAMBIT.sha256,
    }),
    async propose(ctx) {
      const t0 = Date.now();
      const r = await ask(game, ctx, nodes);
      const san = ctx.legal.find((l) => l.uci === r.uci)?.san;
      if (!san) throw new Error(`the engine produced a move the rules reject: ${r.uci}`);
      return { san, reason: `depth ${r.depth}, ${r.nodes} positions`, latencyMs: Date.now() - t0 };
    },
  };
}
