// The hint verifier (D5): before a hint is shown, every move, square, piece and claim it names
// is checked against the board. A hint passes only if all of it is true and it keeps to its level
// (levels 1 and 2 name no move; level 3 suggests a legal move). Anything it cannot verify fails
// the whole hint, and the caller shows the deterministic hint instead (coach.ts settleHint).
// The phrases understood here are the ones the coach is asked to use (coach.ts prompt).
import { Chess, type Square } from 'chess.js';
import type { Color } from '../game/types';
import { boardFacts } from './facts';
import type { Facts, Hint, LastMove, PieceFact, Verdict } from './types';

export interface VerifyOptions {
  /** whose pieces "your" means: the side to move for hints, the player who moved for blunder flags */
  you: Color;
  last?: LastMove | null;
  /** a blunder flag: no level rules, no suggested move */
  flag?: boolean;
}

export const MAX_HINT_CHARS = 320;
const MOVE_RE = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8]=[QRBN]|O-O-O|O-O)[+#]?|\b[a-h][1-8][+#]/g;
const PIECE_RE = /\b(?:(your|my|their|the opponent's|opponent's|the enemy|enemy|white's|black's|white|black)\s+)?(king|queen|rook|bishop|knight|pawn)s?\b(?:\s+(?:on|at|from)\s+([a-h][1-8])\b)?/gi;
const SQUARE_RE = /\b([a-h][1-8])\b/g;
const TYPE: Record<string, PieceFact['piece']> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' };

const strip = (san: string) => san.replace(/[+#]+$/, '');
const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

interface Mention { square?: string; type: PieceFact['piece']; color?: Color; index: number }

export function verifyHint(hint: Hint, fen: string, o: VerifyOptions): Verdict {
  const problems: string[] = [];
  const chess = new Chess(fen);
  const facts = boardFacts(fen, o.last ?? null);
  const legal = chess.moves({ verbose: true });
  const bySan = new Map(legal.map((m) => [strip(m.san), m]));
  const at = new Map(facts.pieces.map((p) => [p.square, p]));
  const text = (hint.text ?? '').trim();
  if (!text) problems.push('empty hint');
  if (text.length > MAX_HINT_CHARS) problems.push('hint too long');

  let substantive = false; // the hint points at something on the board (not only the last move)
  // level rules
  let current: string | null = null; // the move later sentences talk about ("It captures …")
  if (o.flag) {
    if (hint.move) problems.push('a blunder flag suggests no move');
  } else if (hint.level < 3) {
    if (hint.move) problems.push(`level ${hint.level} names a move (${hint.move})`);
  } else {
    if (!hint.move) problems.push('level 3 needs a move');
    else if (!bySan.has(strip(hint.move))) problems.push(`suggested move ${hint.move} is not legal`);
    else { current = bySan.get(strip(hint.move))!.san; substantive = true; }
  }

  const ownerOf = (word: string | undefined): Color | undefined => {
    if (!word) return undefined;
    const w = word.toLowerCase();
    if (w === 'your' || w === 'my') return o.you;
    if (w === 'white' || w === "white's") return 'w';
    if (w === 'black' || w === "black's") return 'b';
    return o.you === 'w' ? 'b' : 'w';
  };
  const destinations = new Set(legal.map((m) => m.to));
  const lastSquares = o.last ? [o.last.uci.slice(0, 2), o.last.uci.slice(2, 4)] : [];
  let context: string | null = null; // the last piece named with its square, for "It …"
  let namesOwnMover = false; // level 2: one of your pieces that can move, named with its square
  const movers = new Set(legal.map((m) => m.from));

  for (const s of sentences(text)) {
    const low = s.toLowerCase();
    // 1. moves written in the text
    const moves: string[] = [];
    for (const m of s.match(MOVE_RE) ?? []) {
      const isLast = !!o.last && strip(m) === strip(o.last.san);
      if (!o.flag && hint.level < 3 && !isLast) { problems.push(`level ${hint.level} names a move (${m})`); continue; }
      const found = bySan.get(strip(m));
      if (found) {
        if (m.endsWith('#') && !found.san.endsWith('#')) problems.push(`${m} is not checkmate`);
        else if (m.endsWith('+') && !/[+#]$/.test(found.san)) problems.push(`${m} is not check`);
        moves.push(found.san);
      } else if (isLast) {
        // talking about the opponent's last move is fine
      } else {
        problems.push(`${m} is not a legal move here`);
      }
    }
    if (moves.length) { current = moves[0]; substantive = true; }
    const rest = s.replace(MOVE_RE, ' ');
    // 2. pieces named, with or without a square
    const mentions: Mention[] = [];
    const consumed = new Set<number>();
    for (const m of rest.matchAll(PIECE_RE)) {
      const type = TYPE[m[2].toLowerCase()];
      const color = ownerOf(m[1]);
      const square = m[3]?.toLowerCase();
      mentions.push({ type, color, square, index: m.index ?? 0 });
      if (square) {
        substantive = true;
        if (at.get(square)?.color === o.you && (color === o.you || (!color && at.get(square)?.color === o.you)) && movers.has(square as Square)) namesOwnMover = true;
        consumed.add((m.index ?? 0) + m[0].toLowerCase().lastIndexOf(square));
        const p = at.get(square);
        if (!p || p.piece !== type || (color && p.color !== color)) problems.push(`there is no ${color ? (color === o.you ? 'your ' : "opponent's ") : ''}${m[2].toLowerCase()} on ${square}`);
      } else if (!facts.pieces.some((p) => p.piece === type && (!color || p.color === color))) {
        problems.push(`there is no ${m[2].toLowerCase()} of that colour`);
      }
    }
    // 3. bare squares: occupied, a legal destination, or part of the last move
    const squares: { sq: string; index: number }[] = mentions.filter((m) => m.square).map((m) => ({ sq: m.square!, index: m.index }));
    for (const m of rest.matchAll(SQUARE_RE)) {
      const i = m.index ?? 0;
      if (consumed.has(i)) continue;
      const sq = m[1];
      squares.push({ sq, index: i });
      if (!at.has(sq) && !destinations.has(sq as Square) && !lastSquares.includes(sq)) problems.push(`${sq} is empty and no move goes there`);
    }
    squares.sort((a, b) => a.index - b.index);
    const named = squares.map((x) => x.sq);
    const subject = named[0] ?? (mentions.length === 0 && /\b(it|its)\b/.test(low) ? context : null);
    const typed = mentions.find((m) => !m.square);
    const exists = (pred: (p: PieceFact) => boolean) => facts.pieces.some((p) => pred(p) && (!typed || (p.piece === typed.type && (!typed.color || p.color === typed.color))) && (typed?.color || !/\byour\b/.test(low) || p.color === o.you));
    const onSubject = (pred: (p: PieceFact) => boolean, what: string) => {
      if (subject) {
        const p = at.get(subject);
        if (!p || !pred(p)) problems.push(`the piece on ${subject} is not ${what}`);
      } else if (!exists(pred)) problems.push(`no piece is ${what}`);
    };

    // 4. claims
    if (/\b(checkmate|mate|check|checks|captures?|capturing|takes?|wins?|hanging|en prise|in danger|loose|attack\w*|threat\w*|defend\w*|protect\w*|guard\w*|undefended|unprotected)\b/.test(low) || /\bmaterial\b/.test(low)) substantive = true;
    const mateWord = /\b(checkmate|mate)\b/.test(low);
    if (mateWord) {
      if (current) { if (!current.endsWith('#')) problems.push(`${current} is not checkmate`); }
      else if (!facts.mates.length) problems.push('there is no checkmate');
    }
    if (/\bin check\b/.test(low)) {
      if (!facts.in_check) problems.push('no one is in check');
    } else if (/\b(check|checks)\b/.test(low)) {
      if (current) { if (!/[+#]$/.test(current)) problems.push(`${current} is not check`); }
      else if (!facts.checks.length) problems.push('there is no check');
    }
    if (/\b(captures?|capturing|takes?|wins?)\b/.test(low)) {
      const target = named.find((sq) => at.has(sq)) ?? named[0];
      if (current) {
        const m = legal.find((x) => x.san === current);
        if (!m || !(m.isCapture() || m.isEnPassant())) problems.push(`${current} captures nothing`);
        else if (target && m.to !== target && !(m.isEnPassant() && target[0] === m.to[0])) problems.push(`${current} does not capture on ${target}`);
      } else {
        const from = mentions.length === 0 && context ? context : null;
        const ok = legal.some((m) => (m.isCapture() || m.isEnPassant()) && (!target || m.to === target) && (!from || m.from === from));
        if (!ok) problems.push(target ? `nothing can capture on ${target}` : 'there is no capture');
      }
    }
    const undefended = /\b(not defended|undefended|unprotected|not protected|no defenders?|nothing (?:protects|defends))\b/.test(low);
    if (undefended) onSubject((p) => p.defenders.length === 0, 'undefended');
    if (/\b(hanging|en prise|in danger|loose)\b/.test(low)) onSubject((p) => p.hanging, 'hanging');
    if (/\b(attacked by|threatened by)\b/.test(low) && named.length >= 2) {
      if (!at.get(named[0])?.attackers.includes(named[1])) problems.push(`${named[1]} does not attack ${named[0]}`);
    } else if (/\b(attacks|attacking|threatens|threatening|targets)\b/.test(low) && named.length >= 2) {
      if (!at.get(named[1])?.attackers.includes(named[0])) problems.push(`${named[0]} does not attack ${named[1]}`);
    } else if (/\b(attacking|threatening)\b/.test(low)) {
      // "X is attacking": X must attack some enemy piece
      if (!subject || !facts.pieces.some((p) => p.attackers.includes(subject))) problems.push(`${subject ?? 'that piece'} attacks nothing`);
    } else if (/\b(attacked|under attack|threatened|attacks|threatens)\b/.test(low)) {
      onSubject((p) => p.attackers.length > 0, 'attacked');
    }
    if (!undefended) {
      if (/\b(defended by|protected by|guarded by)\b/.test(low) && named.length >= 2) {
        if (!at.get(named[0])?.defenders.includes(named[1])) problems.push(`${named[1]} does not defend ${named[0]}`);
      } else if (/\b(defends|protects|guards)\b/.test(low) && named.length >= 2) {
        if (!at.get(named[1])?.defenders.includes(named[0])) problems.push(`${named[0]} does not defend ${named[1]}`);
      } else if (/\b(defended|protected|guarded)\b/.test(low)) {
        onSubject((p) => p.defenders.length > 0, 'defended');
      }
    }
    if (/\b(winning|losing|advantage|better position|worse position|equal)\b/.test(low)) problems.push('an evaluation the board facts cannot check');
    if (/\bmaterial is (even|level)\b/.test(low) && facts.material.w !== facts.material.b) problems.push('material is not even');
    if (/\b(ahead|behind)\b/.test(low) && /\bmaterial\b/.test(low)) {
      const mine = facts.material[o.you], theirs = facts.material[o.you === 'w' ? 'b' : 'w'];
      if (/\bahead\b/.test(low) ? !(mine > theirs) : !(mine < theirs)) problems.push('the material claim is wrong');
      const by = low.match(/\bby (\d+)/);
      if (by && Number(by[1]) !== Math.abs(mine - theirs)) problems.push('the material difference is wrong');
    }
    const lastNamed = mentions.filter((m) => m.square).pop();
    if (lastNamed) context = lastNamed.square!;
  }
  if (text && !o.flag && !substantive) problems.push('the hint points at nothing on the board');
  if (text && !o.flag && hint.level === 2 && !namesOwnMover) problems.push('a level 2 hint must name one of your pieces that can move, with its square');
  return problems.length ? { ok: false, problems: [...new Set(problems)] } : { ok: true };
}

export type { Facts };
