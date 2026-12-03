import { Chess, type Move } from 'chess.js';
import type { Rng } from '../util/rng';
import { FastBoard } from './engine';
import { Board } from '../game/rules';

export type LadderLevel = 'L0' | 'L1' | 'L2' | 'L3';
export const LADDER_LEVELS: LadderLevel[] = ['L0', 'L1', 'L2', 'L3'];
export const LADDER_DESCRIPTION: Record<LadderLevel, string> = {
  L0: 'random legal mover',
  L1: 'greedy: best immediate material, random tie-break',
  L2: 'minimax depth 2, material + simple mobility',
  L3: 'alpha-beta depth 3, material + simple mobility',
};

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const MATE = 10_000;

/** White minus black material, in pawns. */
export function material(fen: string): number {
  let s = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = VALUE[ch.toLowerCase()];
    if (v !== undefined) s += ch === ch.toLowerCase() ? -v : v;
  }
  return s;
}

function immediateGain(m: Move): number {
  let g = 0;
  if (m.captured) g += VALUE[m.captured];
  if (m.promotion) g += VALUE[m.promotion] - 1;
  return g;
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Static eval from the side to move's point of view: material + 0.05 x own mobility. */
function evaluate(fb: FastBoard, ply: number, legalCount: number): number {
  if (legalCount === 0) return fb.inCheck() ? -(MATE - ply) : 0;
  const mat = fb.material();
  return fb.turn * mat + 0.05 * legalCount;
}

function negamax(fb: FastBoard, depth: number, ply: number, alpha: number, beta: number): number {
  const moves = fb.legal();
  if (depth === 0 || moves.length === 0) return evaluate(fb, ply, moves.length);
  if (fb.half >= 100 || fb.insufficient()) return 0;
  moves.sort((a, b) => fb.gain(b) - fb.gain(a));
  let best = -Infinity;
  for (const m of moves) {
    fb.make(m);
    const v = -negamax(fb, depth - 1, ply + 1, -beta, -alpha);
    fb.unmake();
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

function search(fen: string, depth: number, rng: Rng): string {
  const fb = new FastBoard(fen);
  const moves = shuffle(fb.legal(), rng).sort((a, b) => fb.gain(b) - fb.gain(a));
  let best = -Infinity;
  let bestMoves: number[] = [];
  for (const m of moves) {
    fb.make(m);
    // window just below the best so far: ties come back exact, worse moves fail low cheaply
    const v = -negamax(fb, depth - 1, 1, -Infinity, -(best - 1e-6));
    fb.unmake();
    if (v > best + 1e-9) { best = v; bestMoves = [m]; }
    else if (Math.abs(v - best) <= 1e-9) bestMoves.push(m);
  }
  const uci = fb.uci(bestMoves[Math.floor(rng() * bestMoves.length)]);
  const san = new Board(fen).legal().find((x) => x.uci === uci)?.san;
  if (!san) throw new Error(`ladder search produced a move the rules reject: ${uci}`);
  return san;
}

/** Ladder bots (own code, no third-party engine). Returns a SAN move for the side to move. */
export function ladderMove(level: LadderLevel, fen: string, rng: Rng): string {
  const c = new Chess(fen);
  const moves = c.moves({ verbose: true });
  if (!moves.length) throw new Error('ladderMove: no legal moves');
  switch (level) {
    case 'L0':
      return moves[Math.floor(rng() * moves.length)].san;
    case 'L1': {
      const best = Math.max(...moves.map(immediateGain));
      const top = moves.filter((m) => immediateGain(m) === best);
      return top[Math.floor(rng() * top.length)].san;
    }
    case 'L2':
      return search(fen, 2, rng);
    case 'L3':
      return search(fen, 3, rng);
  }
}
