// Deterministic hints and blunder flags from board facts (the coach baseline, plan "Coach (S3)").
// The suggested move is chosen by fixed rules from the same facts the coach SLM sees: a mate in
// one, else the capture that wins the most, else saving the most valuable hanging piece, else a
// safe check, else the greedy ladder move (L1). Texts use only phrases the verifier checks.
import { Chess, type Move, type Square } from 'chess.js';
import type { Color } from '../game/types';
import { ladderMove } from '../players/ladder';
import { makeRng } from '../util/rng';
import { boardFacts, pieceFacts, PIECE_NAME, VALUE } from './facts';
import type { Blunder, Facts, Hint, HintLevel, LastMove, PieceFact } from './types';

type Reason = 'mate' | 'capture' | 'save' | 'check' | 'quiet';
export interface Plan { move: Move; reason: Reason; target?: PieceFact }

const sideName = (c: Color) => (c === 'w' ? 'White' : 'Black');
const owner = (p: PieceFact, you: Color) => (p.color === you ? 'Your' : `${sideName(p.color)}'s`);
const named = (p: PieceFact, you: Color) => `${owner(p, you)} ${PIECE_NAME[p.piece]} on ${p.square}`;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Facts of the position after `m` (who is hanging there). */
function after(chess: Chess, m: Move): PieceFact[] {
  chess.move(m.san);
  const f = pieceFacts(chess);
  chess.undo();
  return f;
}

export function planMove(fen: string, facts: Facts = boardFacts(fen)): Plan | null {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (!legal.length) return null;
  const you = facts.turn;
  const at = new Map(facts.pieces.map((p) => [p.square, p]));
  const mate = legal.find((m) => m.san.endsWith('#'));
  if (mate) return { move: mate, reason: 'mate' };
  // captures, by what they win: a hanging piece for free, else the value difference
  let best: Plan | null = null; let bestGain = 0;
  for (const m of legal) {
    if (!m.isCapture() || m.isEnPassant()) continue;
    const victim = at.get(m.to)!;
    const attacker = VALUE[m.piece.toUpperCase() as PieceFact['piece']];
    const gain = victim.hanging ? VALUE[victim.piece] : VALUE[victim.piece] - attacker;
    if (gain > bestGain) { bestGain = gain; best = { move: m, reason: 'capture', target: victim }; }
  }
  if (best) return best;
  // save the most valuable hanging piece: a move of it to a square where it is not hanging
  const mine = facts.pieces.filter((p) => p.color === you && p.hanging).sort((a, b) => VALUE[b.piece] - VALUE[a.piece]);
  for (const p of mine) {
    for (const m of legal.filter((x) => x.from === p.square)) {
      const moved = after(chess, m).find((q) => q.square === m.to);
      if (moved && !moved.hanging) return { move: m, reason: 'save', target: p };
    }
  }
  // a check that does not leave the checking piece hanging
  for (const m of legal.filter((x) => x.san.endsWith('+'))) {
    const moved = after(chess, m).find((q) => q.square === m.to);
    if (moved && !moved.hanging) return { move: m, reason: 'check' };
  }
  const uci = ladderMove('L1', fen, makeRng(1));
  const m = legal.find((x) => `${x.from}${x.to}${x.promotion ?? ''}` === uci) ?? legal[0];
  return { move: m, reason: 'quiet' };
}

/** Why a move is worth playing, from board facts (used for any chosen move, not only the rules'). */
export function classifyMove(fen: string, m: Move, facts: Facts = boardFacts(fen)): Plan {
  const at = new Map(facts.pieces.map((p) => [p.square, p]));
  if (m.san.endsWith('#')) return { move: m, reason: 'mate' };
  if (m.isCapture() && !m.isEnPassant()) return { move: m, reason: 'capture', target: at.get(m.to) };
  const mover = at.get(m.from);
  if (mover?.hanging) {
    const moved = after(new Chess(fen), m).find((q) => q.square === m.to);
    if (moved && !moved.hanging) return { move: m, reason: 'save', target: mover };
  }
  if (m.san.endsWith('+')) return { move: m, reason: 'check' };
  return { move: m, reason: 'quiet' };
}

/** A hint at `level` about a chosen move; every phrase is one the verifier checks. */
export function explainPlan(fen: string, level: HintLevel, plan: Plan | null, last?: LastMove | null): Hint {
  const facts = boardFacts(fen, last ?? null);
  const you = facts.turn;
  const at = new Map(facts.pieces.map((p) => [p.square, p]));
  if (!plan) return { level, text: 'There are no legal moves: the game is over.' };
  const mover = at.get(plan.move.from)!;
  if (level === 1) {
    if (plan.reason === 'mate') return { level, text: 'There is a checkmate available.' };
    if (facts.in_check) return { level, text: 'You are in check.' };
    if (plan.reason === 'capture') return { level, text: plan.target!.hanging ? `${named(plan.target!, you)} is hanging.` : `${named(plan.target!, you)} can be captured.` };
    if (plan.reason === 'save') return { level, text: `${named(plan.target!, you)} is hanging.` };
    if (plan.reason === 'check') return { level, text: 'Look for a check.' };
    const attacked = facts.pieces.find((p) => p.color === you && p.piece !== 'K' && p.attackers.length);
    if (attacked) return { level, text: `${named(attacked, you)} is attacked.` };
    const mine = facts.material[you], theirs = facts.material[you === 'w' ? 'b' : 'w'];
    const mat = mine === theirs ? 'Material is even.' : mine > theirs ? `You are ahead in material by ${mine - theirs}.` : `You are behind in material by ${theirs - mine}.`;
    return { level, text: `${mat} Look for a safe move that improves a piece.` };
  }
  if (level === 2) return { level, text: `Think about ${lower(named(mover, you))}.` };
  const san = plan.move.san;
  switch (plan.reason) {
    case 'mate': return { level, move: san, text: `${san} is checkmate.` };
    case 'capture': return { level, move: san, text: `Play ${san}. It captures ${named(plan.target!, you).replace(/^Your/, 'your')}.` };
    case 'save': return { level, move: san, text: `Play ${san}. ${named(plan.target!, you)} is in danger where it stands.` };
    case 'check': return { level, move: san, text: `${san} gives check.` };
    default: return { level, move: san, text: `Play ${san}.` };
  }
}

export function deterministicHint(fen: string, level: HintLevel, last?: LastMove | null): Hint {
  const facts = boardFacts(fen, last ?? null);
  return explainPlan(fen, level, planMove(fen, facts), last);
}

/** The same hint shape for a move chosen elsewhere (a chess SLM): SAN or UCI. */
export function hintForMove(fen: string, level: HintLevel, move: string, last?: LastMove | null): Hint | null {
  const chess = new Chess(fen);
  const m = chess.moves({ verbose: true }).find((x) => x.san === move || `${x.from}${x.to}${x.promotion ?? ''}` === move);
  if (!m) return null;
  return explainPlan(fen, level, classifyMove(fen, m), last);
}

/** A blunder: after the move the opponent can mate at once, or a piece worth 3+ is newly hanging. */
export function detectBlunder(fenBefore: string, uci: string): Blunder | null {
  const chess = new Chess(fenBefore);
  const mover = chess.turn();
  const beforeHanging = new Set(pieceFacts(chess).filter((p) => p.color === mover && p.hanging).map((p) => p.square));
  let m: Move;
  try { m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
  const replies = chess.moves({ verbose: true });
  const mate = replies.find((r) => r.san.endsWith('#'));
  if (mate) return { kind: 'mate', move: mate.san };
  const hanging = pieceFacts(chess)
    .filter((p) => p.color === mover && p.hanging && VALUE[p.piece] >= 3)
    .filter((p) => !(p.square === m.to ? beforeHanging.has(m.from) : beforeHanging.has(p.square)))
    .sort((a, b) => VALUE[b.piece] - VALUE[a.piece]);
  if (hanging.length) return { kind: 'hanging', square: hanging[0].square, piece: hanging[0].piece };
  return null;
}

export function blunderText(b: Blunder, fenAfter: string): string {
  void fenAfter;
  return b.kind === 'mate' ? `That allows checkmate with ${b.move}.` : `That leaves your ${PIECE_NAME[b.piece]} on ${b.square} hanging.`;
}

export type { Square };
