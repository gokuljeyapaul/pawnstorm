import { Board, START_FEN } from './rules';
import type { GameRecord, PlayedMove } from './types';
import type { Player } from '../players/types';

export interface PlayGameOptions {
  white: Player;
  black: Player;
  startFen?: string;
  opening?: { id: string; moves: string[]; name?: string };
  maxPlies?: number;
  run?: Record<string, string | number | boolean | undefined>;
  onMove?: (rec: GameRecord) => void;
  signal?: AbortSignal;
}

/** Plays one game to its end, the ply cap (draw by adjudication) or a forfeit. */
export async function playGame(o: PlayGameOptions): Promise<GameRecord> {
  const startFen = o.startFen ?? START_FEN;
  const maxPlies = o.maxPlies ?? 200;
  const board = new Board(startFen);
  const rec: GameRecord = {
    white: o.white.id, black: o.black.id, startFen,
    opening: o.opening ? `${o.opening.id}${o.opening.name ? ' ' + o.opening.name : ''}` : undefined,
    moves: [], result: '*', termination: 'none',
    metadata: { white: o.white.metadata(), black: o.black.metadata(), run: { ...(o.run ?? {}), max_plies: maxPlies, opening: o.opening?.id } },
  };
  const push = (m: PlayedMove) => { rec.moves.push(m); o.onMove?.(rec); };
  for (const san of o.opening?.moves ?? []) {
    const fenBefore = board.fen();
    const mv = board.play(san);
    if (!mv) throw new Error(`opening ${o.opening?.id}: illegal move ${san}`);
    push({ ply: rec.moves.length + 1, san: mv.san, uci: mv.uci, fenBefore, by: 'opening' });
  }
  for (;;) {
    const out = board.outcome();
    if (out.over) { rec.result = out.result; rec.termination = out.termination; break; }
    if (rec.moves.length >= maxPlies) { rec.result = '1/2-1/2'; rec.termination = 'adjudication_max_plies'; break; }
    if (o.signal?.aborted) { rec.result = '*'; rec.termination = 'none'; break; }
    const side = board.turn();
    const player = side === 'w' ? o.white : o.black;
    const fenBefore = board.fen();
    const key = fenBefore.split(' ').slice(0, 4).join(' ');
    const repetitions = rec.moves.filter((m) => m.fenBefore.split(' ').slice(0, 4).join(' ') === key).length;
    const p = await player.propose({ fen: fenBefore, history: board.history(), legal: board.legal(), ply: rec.moves.length + 1, uciHistory: rec.moves.map((m) => m.uci), repetitions });
    if (p.forfeit) {
      rec.result = side === 'w' ? '0-1' : '1-0';
      rec.termination = 'forfeit_illegal';
      rec.forfeit = { by: side, attempts: p.attempts ?? [] };
      break;
    }
    const mv = board.play(p.san);
    if (!mv) throw new Error(`${player.id} proposed an illegal move "${p.san}" (players must return a legal move or forfeit)`);
    push({ ply: rec.moves.length + 1, san: mv.san, uci: mv.uci, fenBefore, by: side === 'w' ? 'white' : 'black', reason: p.reason, flagged: p.flagged || undefined, attempts: p.attempts, latencyMs: p.latencyMs });
  }
  o.onMove?.(rec);
  return rec;
}
