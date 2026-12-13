// The built-in gambit engine (plan D17, A34): an alpha-beta search (S4) with a small evaluation
// network (N4, two points of view, 16-bit integer arithmetic in WebAssembly SIMD), written for the
// owner's gambit project (MIT) and copied in as `fast-engine.ts`. Its network ships with the app,
// pinned here by size and sha256 and checked before every load; a file that does not match is
// refused, never played. In the browser the search runs in a Web Worker (worker.ts) so the page
// stays responsive; the arena CLI and tests run the same core in-process.
import { Board, EXT_RECOMMENDED, MATE, Search4, WasmNet, Weights, historyHashes } from './fast-engine';
import { ThreadPool, type WorkerLike } from './fast-threads';
import type { Player, TurnContext } from '../types';
import { GAMBIT, type Budget } from './pin';

export { GAMBIT, ENGINE_SEAT, engineBudget, engineLevel, EngineFileError, checkNetwork } from './pin';

export interface EngineMove { uci: string; depth: number; score: number; nodes: number; threads: number }
/** a position's evaluation: `cp` in centipawns from White's side (positive: White is ahead), or `mate`
 *  in moves (positive: White mates), from a search of `nodes` positions to `depth` */
export interface EngineEval { fen: string; cp: number; mate: number | null; depth: number; nodes: number }

/** the search additions measured in gambit (G3, docs/ENGINE.md): +201 Elo for all six at equal time;
 *  the five that each helped are on, and since A40 static exchange evaluation in the capture search
 *  (G7, +37 at equal time); all of them in play, in the arena and in "who's ahead" */
export const SEARCH_EXT = EXT_RECOMMENDED;
export const SEARCH_EXT_NAME = Object.keys(EXT_RECOMMENDED).join('+');
/** positions searched for "who's ahead": about a tenth of a second on the building host */
export const EVAL_NODES = 40_000;

/** The engine itself: one network, and one search per game (its table carries over between moves).
 *  Searches run one at a time. A budget with more than one thread searches with helper threads that
 *  share one table (Lazy SMP, gambit's fast-threads.ts); `spawn` starts a helper, and without it the
 *  engine stays on one thread. */
export class EngineCore {
  private games = new Map<number, { s: Search4; threads: number }>();
  private pool: Promise<ThreadPool> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private constructor(private buf: ArrayBuffer, private net: Weights, private wasm: WasmNet, private spawn?: () => WorkerLike) {}
  static async create(buf: ArrayBuffer, spawn?: () => WorkerLike): Promise<EngineCore> {
    const net = new Weights(buf);
    return new EngineCore(buf.slice(0), net, await WasmNet.create(net), spawn);
  }
  move(game: number, fen: string, uciHistory: string[] | undefined, budget: Budget): Promise<EngineMove> {
    const run = this.queue.then(() => this.search(game, fen, uciHistory, budget));
    this.queue = run.catch(() => undefined);
    return run;
  }
  private async search(game: number, fen: string, uciHistory: string[] | undefined, budget: Budget): Promise<EngineMove> {
    const threads = this.spawn ? budget.threads : 1;
    const pool = threads > 1 ? await (this.pool ??= ThreadPool.create(this.buf, threads, this.spawn!, SEARCH_EXT)) : null;
    let g = this.games.get(game);
    if (!g || g.threads !== threads) {
      g = { s: new Search4((b) => b.cp(), budget.nodes, 8, 64, pool ? { table: pool.table, ext: SEARCH_EXT } : { ext: SEARCH_EXT }), threads };
      this.games.set(game, g);
      // each search keeps a ~20 MB table: keep only the two most recent games (both seats of a watched game)
      for (const k of this.games.keys()) if (this.games.size > 2) this.games.delete(k);
    }
    g.s.setMaxNodes(budget.nodes);
    g.s.setTimeBudget(budget.timeMs);
    const bd = new Board(fen, this.net, this.wasm);
    const hist = historyHashes(uciHistory);
    if (pool) {
      const r = await pool.best(g.s, bd, fen, hist);
      return { uci: r.uci, depth: r.depth, score: r.score, nodes: r.nodes + r.helperNodes, threads: pool.threads };
    }
    const r = g.s.best(bd, hist);
    return { uci: r.uci, depth: r.depth, score: r.score, nodes: r.nodes, threads: 1 };
  }
  /** "who's ahead": a short search of the position, its score turned to White's side. Its own search
   *  and table, so it never disturbs a game's; queued behind any move being searched. */
  evaluate(fen: string, uciHistory: string[] | undefined, nodes = EVAL_NODES): Promise<EngineEval> {
    const run = this.queue.then(() => {
      this.evalSearch ??= new Search4((b) => b.cp(), nodes, 8, 16, { ext: SEARCH_EXT });
      this.evalSearch.setMaxNodes(nodes);
      this.evalSearch.setTimeBudget(null);
      const r = this.evalSearch.best(new Board(fen, this.net, this.wasm), historyHashes(uciHistory));
      return toEval(fen, r.score, r.depth, r.nodes);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
  private evalSearch: Search4 | null = null;
  close() { void this.pool?.then((p) => p.close()); }
}

/** the search's score (side to move, centipawns; mates near MATE) as White's evaluation */
export function toEval(fen: string, score: number, depth: number, nodes: number): EngineEval {
  const white = fen.split(' ')[1] !== 'b';
  const s = white ? score : -score;
  const mateIn = Math.abs(s) >= MATE - 1000 ? Math.ceil((MATE - Math.abs(s)) / 2) * Math.sign(s) : null;
  return { fen, cp: mateIn === null ? Math.round(s) : 0, mate: mateIn, depth, nodes };
}

export type AskMove = (game: number, ctx: TurnContext, budget: Budget) => Promise<EngineMove>;

let nextGame = 1;

/** A player for one game. `ask` runs the search (in a worker in the browser, in-process in Node). */
export function makeEnginePlayer(ask: AskMove, budget: Budget): Player {
  const game = nextGame++;
  const per = budget.timeMs ? `about ${budget.timeMs / 1000} s per move` : `${budget.nodes} positions per move`;
  return {
    id: GAMBIT.seat,
    kind: 'ladder', // a bot: plays the move it computes, no prompt and no retries
    metadata: () => ({
      bot: 'gambit',
      bot_description: `gambit engine${budget.level ? ` (${budget.level})` : ''}: ${GAMBIT.search} alpha-beta search (with ${SEARCH_EXT_NAME}) with the N4 evaluation network, ${per}, ${budget.threads === 1 ? 'one thread' : `${budget.threads} threads (not exactly repeatable)`}`,
      engine_search: GAMBIT.search, engine_search_ext: SEARCH_EXT_NAME, engine_level: budget.level ?? undefined, engine_nodes: budget.timeMs ? undefined : budget.nodes,
      engine_time_ms: budget.timeMs ?? undefined, engine_threads: budget.threads,
      engine_net: GAMBIT.network, engine_net_sha256: GAMBIT.sha256,
    }),
    async propose(ctx) {
      const t0 = Date.now();
      const r = await ask(game, ctx, budget);
      const san = ctx.legal.find((l) => l.uci === r.uci)?.san;
      if (!san) throw new Error(`the engine produced a move the rules reject: ${r.uci}`);
      return { san, reason: `depth ${r.depth}, ${r.nodes} positions${r.threads > 1 ? `, ${r.threads} threads` : ''}`, latencyMs: Date.now() - t0 };
    },
  };
}
