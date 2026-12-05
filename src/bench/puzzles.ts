// Puzzles (D10, UC07): a fixed subset of the Lichess puzzle database (CC0). moves[0] is the
// opponent's move that sets the puzzle; the solver plays moves[1], moves[3], ... A solver move is
// correct if it is the solution move or it checkmates (the Lichess rule). Scored as "first move
// correct" and "full line correct", per theme.
import { Board } from '../game/rules';
import type { Player } from '../players/types';
import { fingerprintOf } from './fingerprint';

export interface Puzzle { id: string; theme: string; themes: string[]; rating: number; fen: string; moves: string[]; ci: boolean }
export interface PuzzleScore { first: boolean; full: boolean }
export interface PuzzleAttempt extends PuzzleScore { id: string; theme: string; rating: number; answers: string[]; forfeit: boolean; ms: number }
export interface Accuracy { n: number; first: number; full: number; firstRate: number; fullRate: number }
export interface PuzzleReport { total: Accuracy; byTheme: Record<string, Accuracy> }
export interface PuzzleResult {
  kind: 'puzzles';
  id: string;
  created: string;
  settings: { player: string; set: 'ci' | 'all'; count: number; mode: string; seed: number };
  player: Record<string, string | number | boolean | undefined>;
  attempts: PuzzleAttempt[];
  report: PuzzleReport;
  fingerprint: string;
  complete: boolean;
}

export function parsePuzzles(jsonl: string): Puzzle[] {
  return jsonl.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Puzzle);
}

function isCorrect(board: Board, uci: string, want: string): boolean {
  if (uci === want) return true;
  const b = new Board(board.fen());
  if (!b.play(uci)) return false;
  return b.outcome().termination === 'checkmate';
}

/** answers: the solver's moves in order, as UCI */
export function scorePuzzle(p: Puzzle, answers: string[]): PuzzleScore {
  const b = new Board(p.fen);
  b.play(p.moves[0]);
  let first: boolean | null = null;
  let full = true;
  for (let i = 1, n = 0; i < p.moves.length; i += 2, n++) {
    const a = answers[n];
    const good = a !== undefined && isCorrect(b, a, p.moves[i]);
    if (first === null) first = good;
    if (!good) { full = false; break; }
    b.play(a);
    if (b.outcome().termination === 'checkmate') break;
    if (i + 1 < p.moves.length) b.play(p.moves[i + 1]);
  }
  return { first: !!first, full };
}

/** walks the player through the line; it stops at the first wrong move, a forfeit, or a mate */
export async function solvePuzzle(p: Puzzle, player: Player): Promise<PuzzleAttempt> {
  const b = new Board(p.fen);
  const uciHistory = [p.moves[0]];
  b.play(p.moves[0]);
  const answers: string[] = [];
  let forfeit = false;
  const t0 = performance.now();
  for (let i = 1; i < p.moves.length; i += 2) {
    const legal = b.legal();
    const prop = await player.propose({ fen: b.fen(), history: b.history(), legal, ply: i + 1, uciHistory: uciHistory.slice(), repetitions: 0 });
    if (prop.forfeit) { forfeit = true; break; }
    const mv = legal.find((m) => m.san === prop.san);
    if (!mv) { forfeit = true; break; }
    answers.push(mv.uci);
    if (!isCorrect(b, mv.uci, p.moves[i])) break;
    b.play(mv.uci); uciHistory.push(mv.uci);
    if (b.outcome().termination === 'checkmate' || i + 1 >= p.moves.length) break;
    b.play(p.moves[i + 1]); uciHistory.push(p.moves[i + 1]);
  }
  return { id: p.id, theme: p.theme, rating: p.rating, answers, ...scorePuzzle(p, answers), forfeit, ms: Math.round(performance.now() - t0) };
}

function acc(list: PuzzleAttempt[]): Accuracy {
  const n = list.length, first = list.filter((a) => a.first).length, full = list.filter((a) => a.full).length;
  return { n, first, full, firstRate: n ? first / n : 0, fullRate: n ? full / n : 0 };
}
export function puzzleReport(attempts: PuzzleAttempt[]): PuzzleReport {
  const themes = [...new Set(attempts.map((a) => a.theme))].sort();
  return { total: acc(attempts), byTheme: Object.fromEntries(themes.map((t) => [t, acc(attempts.filter((a) => a.theme === t))])) };
}

export async function runPuzzles(set: 'ci' | 'all', puzzles: Puzzle[], spec: string, make: (seed: number, p: Puzzle) => Promise<Player>, o: { seed?: number; mode?: string; onPuzzle?(r: PuzzleResult): void; signal?: AbortSignal; resume?: Pick<PuzzleResult, 'id' | 'created' | 'attempts' | 'player'>; max?: number } = {}): Promise<PuzzleResult> {
  const seed = o.seed ?? 1;
  const settings = { player: spec, set, count: puzzles.length, mode: o.mode ?? 'listed', seed };
  const base = { kind: 'puzzles' as const, id: o.resume?.id ?? `puzzles-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, created: o.resume?.created ?? new Date().toISOString(), settings };
  const attempts: PuzzleAttempt[] = [...(o.resume?.attempts ?? [])];
  attempts.forEach((a, i) => { if (a.id !== puzzles[i]?.id) throw new Error(`resumed attempt ${i} is puzzle ${a.id}, not ${puzzles[i]?.id}`); });
  let meta: PuzzleResult['player'] = o.resume?.player ?? {};
  let fresh = 0;
  const result = async (complete: boolean): Promise<PuzzleResult> => ({
    ...base, player: meta, attempts: attempts.slice(), report: puzzleReport(attempts), complete,
    fingerprint: await fingerprintOf({ settings, player: meta, attempts: attempts.map(({ id, answers, forfeit }) => ({ id, answers, forfeit })) }),
  });
  for (let i = attempts.length; i < puzzles.length; i++) {
    if (o.signal?.aborted || (o.max !== undefined && fresh >= o.max)) break;
    fresh++;
    const player = await make(seed * 1000 + i, puzzles[i]);
    if (i === 0 || !Object.keys(meta).length) meta = player.metadata();
    attempts.push(await solvePuzzle(puzzles[i], player));
    o.onPuzzle?.(await result(false));
  }
  return result(attempts.length === puzzles.length);
}
