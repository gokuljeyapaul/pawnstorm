import { Chess } from 'chess.js';
import { Board, type LegalMove } from '../game/rules';
import type { ParseResult } from '../game/types';

// Reply contract: fixtures/replies/README.md (prompt profile v1).

const CASTLE = /^(O-O-O|O-O|0-0-0|0-0)$/i;
const UCI = /^([a-h][1-8])-?([a-h][1-8])(?:=?([qrbn]))?$/i;
const SAN = /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([QRBN]))?$/;

interface Token { text: string; kind: 'castle' | 'uci' | 'san'; }

function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (let raw of text.split(/[\s,;()[\]"'`*_|<>]+/)) {
    raw = raw.replace(/^\d+\.+/, '').replace(/e\.p\.?$/i, '').replace(/[.!?:]+$/, '').replace(/[+#]+[!?]*$/, '').replace(/[!?]+$/, '');
    if (!raw) continue;
    if (CASTLE.test(raw)) out.push({ text: raw.toUpperCase().replace(/0/g, 'O'), kind: 'castle' });
    else if (UCI.test(raw) && /^[a-h][1-8]-?[a-h][1-8]/i.test(raw)) out.push({ text: raw.toLowerCase().replace(/[-=]/g, ''), kind: 'uci' });
    else if (SAN.test(raw)) out.push({ text: raw, kind: 'san' });
  }
  return out;
}

const strip = (s: string) => s.replace(/[+#]$/, '');

/** Every legal move a token can name (0, 1 or several). */
function matches(tok: Token, legal: LegalMove[]): LegalMove[] {
  if (tok.kind === 'castle') return legal.filter((m) => strip(m.san) === tok.text);
  if (tok.kind === 'uci') return legal.filter((m) => m.uci === tok.text);
  const t = tok.text.replace(/=?([QRBN])$/, (_x, p) => (/[a-h][18]=?[QRBN]$/.test(tok.text) ? `=${p}` : p));
  const exact = legal.filter((m) => strip(m.san) === t);
  if (exact.length) return exact;
  const noX = t.replace('x', '');
  return legal.filter((m) => strip(m.san).replace('x', '') === noX);
}

/** A SAN token like "Nd2" that two or more pieces of that type could play. */
function ambiguous(tok: Token, fen: string): boolean {
  if (tok.kind !== 'san') return false;
  const m = SAN.exec(tok.text);
  if (!m || !m[1] || m[2] || m[3]) return false;
  const c = new Chess(fen);
  const moves = c.moves({ verbose: true }).filter((x) => x.piece === m[1].toLowerCase() && x.to === m[5]);
  return moves.length >= 2;
}

function flippedLegal(fen: string): LegalMove[] {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try {
    return new Board(f.join(' ')).legal();
  } catch {
    return [];
  }
}

function classify(tok: Token, fen: string): ParseResult {
  if (ambiguous(tok, fen)) return { ok: false, error: 'ambiguous', detail: `${tok.text} could mean more than one piece`, candidate: tok.text };
  if (matches(tok, flippedLegal(fen)).length) return { ok: false, error: 'wrong_side', detail: `${tok.text} is a move for the other side`, candidate: tok.text };
  return { ok: false, error: 'illegal', detail: `${tok.text} is not legal here`, candidate: tok.text };
}

const REASON_MARK = /\n|\s+because\b|\s+-\s+|\s+—\s+|\s+–\s+|\breason\b/i;

function decide(cands: Token[], legal: LegalMove[], fen: string, reason: string): ParseResult | null {
  if (!cands.length) return null;
  const legalHits = new Map<string, LegalMove>();
  let ambiguousHit: Token | null = null;
  for (const t of cands) {
    const ms = matches(t, legal);
    if (ms.length === 1) legalHits.set(ms[0].uci, ms[0]);
    else if (ms.length > 1 && !ambiguousHit) ambiguousHit = t;
  }
  if (legalHits.size === 1) {
    const [mv] = [...legalHits.values()];
    return { ok: true, san: mv.san, uci: mv.uci, reason };
  }
  if (legalHits.size > 1) return { ok: false, error: 'multiple_moves', detail: [...legalHits.values()].map((m) => m.san).join(', ') };
  if (ambiguousHit) return { ok: false, error: 'ambiguous', detail: `${ambiguousHit.text} could mean more than one move`, candidate: ambiguousHit.text };
  return classify(cands[0], fen);
}

function cleanReason(s: string): string {
  return s.replace(/^[\s:*_\-—–.]+/, '').replace(/^(reason|because)\b[\s:*_-]*/i, '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** Parse one model reply into exactly one legal move for the side to move in `fen`. */
export function parseReply(text: string, fen: string): ParseResult {
  const t = (text ?? '').trim();
  if (!t) return { ok: false, error: 'empty', detail: 'the reply was empty' };
  const legal = new Board(fen).legal();

  // 1. JSON {"move": ..., "reason": ...}
  const json = t.match(/\{[\s\S]*\}/);
  if (json) {
    try {
      const o = JSON.parse(json[0]) as { move?: unknown; reason?: unknown };
      if (typeof o.move === 'string') {
        const r = decide(tokens(o.move), legal, fen, typeof o.reason === 'string' ? cleanReason(o.reason) : '');
        if (r) return r;
        return { ok: false, error: 'no_move', detail: `"${o.move.slice(0, 20)}" is not a move` };
      }
    } catch {
      /* not JSON: fall through */
    }
  }
  // 2. Labelled "Move: X"
  const lab = t.match(/(?:^|\n)[\s*_#>]*(?:my\s+|best\s+|final\s+)?move[\s*_]*[:=]\s*[*_`]*([^\n]*)/i);
  if (lab) {
    const after = lab[1];
    const movePart = after.split(REASON_MARK)[0];
    const rest = t.slice((lab.index ?? 0) + lab[0].length - after.length + movePart.length);
    const reasonLine = t.match(/(?:^|\n)[\s*_]*reason[\s*_]*[:=-]\s*([^\n]*)/i);
    const r = decide(tokens(movePart), legal, fen, cleanReason(reasonLine ? reasonLine[1] : rest));
    if (r) return r;
  }
  // 3. Unlabelled: the move part is before the first reason marker
  const cut = t.search(REASON_MARK);
  const movePart = cut >= 0 ? t.slice(0, cut) : t;
  const reason = cut >= 0 ? cleanReason(t.slice(cut)) : '';
  const first = decide(tokens(movePart), legal, fen, reason);
  if (first) return first;
  const whole = decide(tokens(t), legal, fen, reason);
  if (whole) return whole;
  return { ok: false, error: 'no_move', detail: 'no move found in the reply' };
}

/** The short, specific error sent back to the model on a retry. */
export function retryMessage(r: ParseResult): string {
  if (r.ok) return '';
  switch (r.error) {
    case 'empty': return 'Your reply was empty. Answer with one move.';
    case 'no_move': return 'No move found in your reply. Answer with one move from the list, like "Move: e4".';
    case 'multiple_moves': return `You gave several moves (${r.detail}). Answer with exactly one move.`;
    case 'illegal': return `${r.candidate ?? 'That move'} is not legal in this position. Pick a move from the legal list.`;
    case 'ambiguous': return `${r.candidate ?? 'That move'} is ambiguous: more than one piece can go there. Add the file or rank, like Nbd2.`;
    case 'wrong_side': return `${r.candidate ?? 'That move'} is a move for the other side. It is your turn; pick one of your own moves.`;
    case 'cap_tokens': return 'Your reply was too long. Answer with one move first.';
    case 'cap_time': return 'Out of time for this move.';
  }
}
