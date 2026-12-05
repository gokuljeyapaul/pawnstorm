// Board facts computed by code (D5): the only things the coach is told, and what every hint is
// checked against. Definitions (also in fixtures/coach/README.md, and computed independently by
// the oracle in tools/gen_coach_fixtures.py):
// - attackers of a piece: enemy pieces that attack its square (direct attacks; pins ignored)
// - defenders: own pieces that attack its square
// - hanging: not a king, attacked, and either undefended or attacked by a cheaper piece
import { Chess, type Square } from 'chess.js';
import type { Color } from '../game/types';
import type { Facts, LastMove, PieceFact } from './types';

export const VALUE: Record<PieceFact['piece'], number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
export const PIECE_NAME: Record<PieceFact['piece'], string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const FILES = 'abcdefgh';
/** a1, b1, … h1, a2, … h8 (the oracle's square order) */
export const SQUARES: Square[] = Array.from({ length: 64 }, (_, i) => `${FILES[i % 8]}${Math.floor(i / 8) + 1}` as Square);
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

export function pieceFacts(chess: Chess): PieceFact[] {
  const out: PieceFact[] = [];
  for (const sq of SQUARES) {
    const p = chess.get(sq);
    if (!p) continue;
    const piece = p.type.toUpperCase() as PieceFact['piece'];
    const att = chess.attackers(sq, other(p.color));
    const dfn = chess.attackers(sq, p.color);
    let hanging = false;
    if (piece !== 'K' && att.length) {
      const cheapest = Math.min(...att.map((a) => { const t = chess.get(a)!.type.toUpperCase() as PieceFact['piece']; return t === 'K' ? 100 : VALUE[t]; }));
      hanging = dfn.length === 0 || cheapest < VALUE[piece];
    }
    out.push({ square: sq, piece, color: p.color, attackers: [...att].sort(), defenders: [...dfn].sort(), hanging });
  }
  return out;
}

export function boardFacts(fen: string, last?: LastMove | null): Facts {
  const chess = new Chess(fen);
  const checks: string[] = []; const captures: string[] = []; const mates: string[] = [];
  for (const m of chess.moves({ verbose: true })) {
    if (m.isCapture() || m.isEnPassant()) captures.push(m.san);
    if (m.san.endsWith('+') || m.san.endsWith('#')) checks.push(m.san);
    if (m.san.endsWith('#')) mates.push(m.san);
  }
  const pieces = pieceFacts(chess);
  const material = { w: 0, b: 0 };
  for (const p of pieces) material[p.color] += VALUE[p.piece];
  const turn = chess.turn();
  let last_move: Facts['last_move'] = null;
  if (last) {
    const to = last.uci.slice(2, 4);
    const threats = pieces.filter((p) => p.color === turn && chess.attackers(p.square as Square, other(turn)).includes(to as Square)).map((p) => p.square).sort();
    last_move = { uci: last.uci, san: last.san, threats };
  }
  return { turn, in_check: chess.inCheck(), checks: checks.sort(), captures: captures.sort(), mates: mates.sort(), material, pieces, last_move };
}
