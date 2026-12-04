// The coach (D5, UC03). The coach SLM is given the position, the move history, the legal moves and
// the board facts computed by code, and answers in a fixed JSON shape. Every hint goes through the
// verifier before it is shown; a hint that fails is replaced by the deterministic hint for the
// position, and the screen says which one it is showing.
import { Board } from '../game/rules';
import type { Color } from '../game/types';
import type { ChatMessage } from '../players/prompt';
import { asciiBoard } from '../players/prompt';
import type { Runtime, Sampling } from '../runtimes/types';
import { boardFacts, PIECE_NAME } from './facts';
import { blunderText, deterministicHint, detectBlunder, hintForMove } from './hints';
import type { Player } from '../players/types';
import type { Blunder, Facts, Hint, HintLevel, LastMove } from './types';
import { verifyHint } from './verifier';

export const COACH_PROMPT_VERSION = 'coach-v1';
export type HintSource = 'coach' | 'fallback' | 'rules';
export interface ShownHint extends Hint { source: HintSource; problems: string[]; /** the model's own reply, for the bench and debugging */ raw?: string }

/** The coach's sampling: greedy and seeded, so the same position gets the same hint. */
export const COACH_SAMPLING = { temperature: 0, top_p: 1, seed: 1, max_tokens: 96 };
export interface ShownFlag { blunder: Blunder; text: string; source: HintSource; problems: string[] }

/** Reads `{"move": "...", "text": "..."}` out of a reply (chatter around it is ignored). */
export function parseCoachReply(text: string, level: HintLevel): Hint | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let raw: unknown;
  try { raw = JSON.parse(m[0]); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { move?: unknown; text?: unknown };
  const t = typeof r.text === 'string' ? r.text.trim() : '';
  if (!t) return null;
  const move = typeof r.move === 'string' && r.move.trim() ? r.move.trim() : undefined;
  return move ? { level, move, text: t } : { level, text: t };
}

/** The hint the user sees: the coach's if it passes the verifier, else the deterministic one. */
export function settleHint(raw: Hint | null, fen: string, level: HintLevel, last?: LastMove | null): ShownHint {
  const you = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const problems = raw ? (raw.level !== level ? [`asked for level ${level}, got level ${raw.level}`] : []) : ['no usable reply'];
  if (raw && !problems.length) {
    const v = verifyHint(raw, fen, { you, last: last ?? null });
    if (v.ok) return { level, ...(raw.move ? { move: raw.move } : {}), text: raw.text, source: 'coach', problems: [] };
    problems.push(...v.problems);
  }
  const det = deterministicHint(fen, level, last ?? null);
  return { ...det, source: 'fallback', problems };
}

// ---- the coach SLM prompt

const LEVEL_TASK: Record<HintLevel, string> = {
  1: 'Give a level 1 hint: say what to look at (a threat, a weak piece, a check). Do not name any move and do not say which piece to move.',
  2: 'Give a level 2 hint: say which of your pieces to move, as "Look at your <piece> on <square>", and why in a few words. Do not name the move or where it goes.',
  3: 'Give a level 3 hint: choose the best move from the legal moves and say why in one short sentence.',
};

/**
 * Board facts as plain sentences, in the phrases the verifier understands. Levels 1 and 2 get no
 * move names (small models repeat what they are given, and those levels must not reveal a move).
 */
export function factLines(f: Facts, you: Color, level: HintLevel = 3): string[] {
  const side = (c: Color) => (c === you ? 'Your' : c === 'w' ? "White's" : "Black's");
  const name = (p: Facts['pieces'][number]) => `${side(p.color)} ${PIECE_NAME[p.piece]} on ${p.square}`;
  const at = new Map(f.pieces.map((p) => [p.square, p]));
  const out: string[] = [];
  if (f.in_check) out.push('You are in check.');
  if (level === 3) {
    for (const m of f.mates) out.push(`${m} is checkmate.`);
    for (const m of f.checks.filter((c) => !f.mates.includes(c))) out.push(`${m} gives check.`);
  } else {
    if (f.mates.length) out.push('You have a checkmate in one move.');
    else if (f.checks.length) out.push('You can give check.');
  }
  for (const p of f.pieces.filter((q) => q.hanging)) out.push(`${name(p)} is hanging.`);
  for (const p of f.pieces.filter((q) => !q.hanging && q.attackers.length && q.piece !== 'K')) out.push(`${name(p)} is attacked, but it is defended.`);
  if (level === 3) {
    for (const m of f.captures) out.push(`${m.replace(/[+#]$/, '')} captures on ${m.replace(/[+#=QRBN]+$/, '').slice(-2)}.`);
  } else {
    const targets = [...new Set(f.captures.map((m) => m.replace(/[+#]$/, '').replace(/=[QRBN]$/, '').slice(-2)))];
    for (const sq of targets) { const p = at.get(sq); if (p) out.push(`You can capture ${name(p).replace(/^Your/, 'your')}.`); }
  }
  const mine = f.material[you], theirs = f.material[you === 'w' ? 'b' : 'w'];
  out.push(mine === theirs ? 'Material is even.' : mine > theirs ? `You are ahead in material by ${mine - theirs}.` : `You are behind in material by ${theirs - mine}.`);
  return out;
}

export function buildCoachMessages(fen: string, history: string[], level: HintLevel, last?: LastMove | null): ChatMessage[] {
  const f = boardFacts(fen, last ?? null);
  const you = f.turn;
  const system = 'You are a friendly chess coach for a beginner. You only state facts from the list you are given. Answer with JSON only.';
  const user = [
    `You are coaching ${you === 'w' ? 'White' : 'Black'}, who is to move.`,
    `Moves so far: ${history.length ? history.join(' ') : '(none)'}`,
    'Board (White pieces are capitals, rank 8 at the top):',
    asciiBoard(fen),
    'Facts (all true):',
    ...factLines(f, you, level).map((l) => `- ${l}`),
    LEVEL_TASK[level],
    'Pick the fact from the list that matters most and say it in one or two short sentences, in your own words.',
    'Name a piece with its owner and square, the way the facts do. Say nothing that is not in the facts.',
    level === 3 ? 'Answer as {"move": "<one of the legal moves>", "text": "<why>"}.' : 'Answer as {"text": "<hint>"}.',
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

const jsonString = 'string ::= "\\"" ( [^"\\\\\\n] )* "\\""';
const tail = 'tail ::= ( [^"\\\\\\n] )*';
/**
 * GBNF for the answer shape. Level 3: the move must be one of the legal moves. Level 2: the text
 * starts by naming one of your pieces that can move ("Look at your knight on f3"); the model picks it.
 */
export function coachGrammar(level: HintLevel, legalSan: string[], movers: string[] = []): string {
  if (level === 2 && movers.length) {
    const alts = movers.map((m) => `"${m}"`).join(' | ');
    return `root ::= "{\\"text\\": \\"Look at your " mover tail "\\"}"\nmover ::= ${alts}\n${tail}`;
  }
  if (level < 3) return `root ::= "{\\"text\\": " string "}"\n${jsonString}`;
  const alts = legalSan.map((s) => `"\\"${s}\\""`).join(' | ');
  return `root ::= "{\\"move\\": " move ", \\"text\\": " string "}"\nmove ::= ${alts}\n${jsonString}`;
}

/** "knight on f3" for each of the side to move's pieces that has a legal move. */
export function moverNames(fen: string): string[] {
  const b = new Board(fen);
  const from = new Set(b.legal().map((m) => m.uci.slice(0, 2)));
  return boardFacts(fen).pieces.filter((p) => p.color === b.turn() && from.has(p.square)).map((p) => `${PIECE_NAME[p.piece]} on ${p.square}`);
}

export interface CoachOptions { sampling: Sampling; timeoutMs: number }

export interface Coach {
  readonly id: string;
  readonly label: string;
  readonly kind: 'rules' | 'model' | 'move-model';
  hint(fen: string, history: string[], level: HintLevel, last?: LastMove | null): Promise<ShownHint>;
  /** After a move: a blunder flag, or null. */
  flag(fenBefore: string, uci: string, fenAfter: string, history: string[]): Promise<ShownFlag | null>;
}

export function rulesCoach(label: string): Coach {
  return {
    id: 'rules', label, kind: 'rules',
    async hint(fen, _history, level, last) { return { ...deterministicHint(fen, level, last ?? null), source: 'rules', problems: [] }; },
    async flag(fenBefore, uci, fenAfter) {
      const b = detectBlunder(fenBefore, uci);
      return b ? { blunder: b, text: blunderText(b, fenAfter), source: 'rules', problems: [] } : null;
    },
  };
}

/** A coach SLM; calls on one runtime are queued so a coach and a player can share a model. */
export function modelCoach(id: string, label: string, runtime: Runtime, o: CoachOptions): Coach {
  const grammar = runtime.info().supportsGrammar;
  return {
    id, label, kind: 'model',
    async hint(fen, history, level, last) {
      const legal = legalSan(fen);
      let raw: Hint | null;
      let text: string;
      try {
        const r = await runtime.chat(buildCoachMessages(fen, history, level, last), { sampling: o.sampling, timeoutMs: o.timeoutMs, grammar: grammar ? coachGrammar(level, legal, moverNames(fen)) : undefined });
        text = r.text;
        raw = parseCoachReply(r.text, level);
      } catch (e) { raw = null; text = `[error] ${String((e as Error)?.message ?? e)}`; }
      return { ...settleHint(raw, fen, level, last ?? null), raw: text };
    },
    async flag(fenBefore, uci, fenAfter, history) {
      const b = detectBlunder(fenBefore, uci);
      if (!b) return null;
      const you = fenBefore.split(' ')[1] === 'b' ? 'b' : 'w';
      const fact = blunderText(b, fenAfter);
      let text: string | null;
      try {
        const msgs: ChatMessage[] = [
          { role: 'system', content: 'You are a friendly chess coach for a beginner. Answer with JSON only.' },
          { role: 'user', content: `Moves so far: ${history.join(' ')}\nThe player just made a mistake. The fact is: ${fact}\nTell the player in one short sentence, kindly, using that fact (keep the piece and the square). Answer as {"text": "<sentence>"}.` },
        ];
        const r = await runtime.chat(msgs, { sampling: o.sampling, timeoutMs: o.timeoutMs, grammar: grammar ? coachGrammar(1, []) : undefined });
        text = parseCoachReply(r.text, 1)?.text ?? null;
      } catch { text = null; }
      const problems: string[] = [];
      if (text) {
        const v = verifyHint({ level: 1, text }, fenAfter, { you, flag: true });
        const keeps = b.kind === 'mate' ? text.includes(b.move.replace(/[+#]$/, '')) : text.includes(b.square);
        if (v.ok && keeps) return { blunder: b, text, source: 'coach', problems };
        if (!v.ok) problems.push(...v.problems);
        if (!keeps) problems.push('the flag does not name the piece or move');
      } else problems.push('no usable reply');
      return { blunder: b, text: fact, source: 'fallback', problems };
    },
  };
}

/**
 * A coach whose suggested move comes from a chess-trained SLM that cannot write sentences (for
 * example a chess-token model): the SLM picks the move, and the words are built from board facts
 * about that move. Hints are still verified; a failed or forfeited answer falls back.
 */
export function moveCoach(id: string, label: string, player: Player): Coach {
  const rules = rulesCoach(label);
  return {
    id, label, kind: 'move-model',
    async hint(fen, history, level, last) {
      let raw: Hint | null = null;
      const problems: string[] = [];
      try {
        const p = await player.propose({ fen, history, legal: new Board(fen).legal(), ply: history.length + 1 });
        if (p.forfeit || p.flagged) problems.push('the model gave no legal move');
        else raw = hintForMove(fen, level, p.san, last ?? null);
      } catch (e) { problems.push(String((e as Error)?.message ?? e)); }
      const shown = settleHint(raw, fen, level, last ?? null);
      return problems.length ? { ...shown, source: 'fallback', problems: [...problems, ...shown.problems] } : shown;
    },
    flag: (a, b, c, d) => rules.flag(a, b, c, d),
  };
}

export const legalSan = (fen: string) => new Board(fen).legal().map((m) => m.san);
