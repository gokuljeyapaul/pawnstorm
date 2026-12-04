// A16 — the coach's board facts, deterministic hints, blunder flags and hint verifier, checked
// against fixtures computed by an independent oracle (tools/gen_coach_fixtures.py, python-chess,
// host-only): every true hint passes, every seeded false claim is caught and the shown hint falls
// back to the deterministic one, and no hint reveals more than its level.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Board } from '../../src/game/rules';
import { boardFacts } from '../../src/coach/facts';
import { verifyHint } from '../../src/coach/verifier';
import { deterministicHint, detectBlunder, blunderText } from '../../src/coach/hints';
import { parseCoachReply, settleHint } from '../../src/coach/coach';
import type { Facts, Hint, HintLevel } from '../../src/coach/types';

interface Pos { id: string; fen: string; last_move: (Facts['last_move']); facts: Facts; true_hints: Hint[] }
interface FalseHint extends Hint { id: string; position_id: string; kind: string }
const positions = (JSON.parse(readFileSync('fixtures/coach/positions.json', 'utf8')) as { positions: Pos[] }).positions;
const falses = (JSON.parse(readFileSync('fixtures/coach/false_hints.json', 'utf8')) as { hints: FalseHint[] }).hints;
const byId = new Map(positions.map((p) => [p.id, p]));
const last = (p: Pos) => (p.last_move ? { uci: p.last_move.uci, san: p.last_move.san } : null);
const LEVELS: HintLevel[] = [1, 2, 3];
// a move written in the text (piece letter, capture or castling); a bare square is not a move
const MOVE_TOKEN = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?/;

describe('A16 board facts match the oracle', () => {
  it('has at least 100 positions and 30 seeded false hints of every kind', () => {
    expect(positions.length).toBeGreaterThanOrEqual(100);
    expect(falses.length).toBeGreaterThanOrEqual(30);
    expect(new Set(falses.map((f) => f.kind))).toEqual(new Set(['wrong_square', 'wrong_piece', 'imaginary_check', 'imaginary_capture', 'illegal_move', 'false_undefended', 'false_attacked', 'level_leak', 'false_mate']));
  });
  for (const p of positions) {
    it(`facts for ${p.id}`, () => {
      expect(boardFacts(p.fen, last(p))).toEqual(p.facts);
    });
  }
});

describe('A16 verifier: every true fixture hint passes', () => {
  for (const p of positions) {
    it(`true hints pass for ${p.id}`, () => {
      for (const h of p.true_hints) {
        const v = verifyHint(h, p.fen, { you: p.facts.turn, last: last(p) });
        expect(v, `${h.text}`).toEqual({ ok: true });
      }
    });
  }
});

describe('A16 verifier: every seeded false claim is caught and the hint falls back', () => {
  const kinds = [...new Set(falses.map((f) => f.kind))];
  for (const kind of kinds) {
    it(`catches every ${kind} hint and shows the deterministic hint instead`, () => {
      for (const f of falses.filter((x) => x.kind === kind)) {
        const p = byId.get(f.position_id)!;
        const v = verifyHint(f, p.fen, { you: p.facts.turn, last: last(p) });
        expect(v.ok, `${f.id}: ${f.text}`).toBe(false);
        const shown = settleHint(f, p.fen, f.level, last(p));
        expect(shown.source, f.id).toBe('fallback');
        expect(shown.problems.length, f.id).toBeGreaterThan(0);
        const det = deterministicHint(p.fen, f.level, last(p));
        expect({ level: shown.level, move: shown.move, text: shown.text }).toEqual({ level: det.level, move: det.move, text: det.text });
      }
    });
  }
  it('a true hint is shown unchanged, marked as the coach\'s', () => {
    const p = positions.find((x) => x.true_hints.some((h) => h.level === 3))!;
    const h = p.true_hints.find((x) => x.level === 3)!;
    const shown = settleHint(h, p.fen, 3, last(p));
    expect(shown).toMatchObject({ ...h, source: 'coach', problems: [] });
  });
  it('a missing or unparsable coach reply falls back', () => {
    const p = positions[1];
    expect(settleHint(null, p.fen, 1, last(p)).source).toBe('fallback');
  });
  it('a hint for the wrong level falls back (a level-2 request answered with a move)', () => {
    const p = positions.find((x) => x.true_hints.some((h) => h.level === 3))!;
    const h = p.true_hints.find((x) => x.level === 3)!;
    expect(verifyHint({ ...h, level: 2 }, p.fen, { you: p.facts.turn }).ok).toBe(false);
    expect(settleHint({ ...h, level: 2 }, p.fen, 2, last(p)).source).toBe('fallback');
  });
});

describe('A16 deterministic hints', () => {
  for (const p of positions) {
    it(`deterministic hints for ${p.id} are true and keep to their level`, () => {
      const b = new Board(p.fen);
      const legal = new Set(b.legal().map((m) => m.san));
      for (const level of LEVELS) {
        const h = deterministicHint(p.fen, level, last(p));
        expect(h.level).toBe(level);
        expect(h.text.length, `${p.id} L${level}`).toBeGreaterThan(0);
        expect(verifyHint(h, p.fen, { you: p.facts.turn, last: last(p) }), `${p.id} L${level}: ${h.text}`).toEqual({ ok: true });
        if (level < 3) {
          expect(h.move).toBeUndefined();
          expect(h.text).not.toMatch(MOVE_TOKEN);
        } else {
          expect(legal.has(h.move!), `${p.id}: ${h.move}`).toBe(true);
        }
      }
    });
  }
  it('level 3 takes a mate in one when there is one', () => {
    const p = byId.get('mate-scholar')!;
    expect(deterministicHint(p.fen, 3).move).toBe('Qxf7#');
  });
  it('level 3 wins a hanging queen', () => {
    const p = byId.get('hanging-queen')!;
    expect(deterministicHint(p.fen, 3, last(p)).move).toBe('Nxh4');
  });
});

describe('A16 blunder flags', () => {
  it('flags a move that leaves a piece hanging, naming the piece and its square', () => {
    const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const b = detectBlunder(before, 'f1a6');
    expect(b).toEqual({ kind: 'hanging', square: 'a6', piece: 'B' });
    const after = new Board(before); after.play('f1a6');
    const text = blunderText(b!, after.fen());
    expect(text).toMatch(/bishop/i);
    expect(text).toMatch(/a6/);
    expect(verifyHint({ level: 1, text }, after.fen(), { you: 'w', flag: true })).toEqual({ ok: true });
  });
  it('flags a move that allows mate in one', () => {
    const before = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
    const b = detectBlunder(before, 'g2g4');
    expect(b).toEqual({ kind: 'mate', move: 'Qh4#' });
    const after = new Board(before); after.play('g2g4');
    const text = blunderText(b!, after.fen());
    expect(text).toContain('Qh4#');
    expect(verifyHint({ level: 1, text }, after.fen(), { you: 'w', flag: true })).toEqual({ ok: true });
  });
  it('does not flag sound moves or an even trade', () => {
    expect(detectBlunder('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4')).toBeNull();
    // Nxe5 Nxe5 style: a knight that can be taken by a knight but is defended is not hanging
    expect(detectBlunder('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'b1c3')).toBeNull();
  });
  it('a false flag text is refused', () => {
    const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const after = new Board(before); after.play('f1a6');
    expect(verifyHint({ level: 1, text: 'That leaves your knight on a6 hanging.' }, after.fen(), { you: 'w', flag: true }).ok).toBe(false);
    expect(verifyHint({ level: 1, text: 'That leaves your bishop on b5 hanging.' }, after.fen(), { you: 'w', flag: true }).ok).toBe(false);
  });
});

describe('A16 coach reply parsing', () => {
  it('reads the JSON answer, with or without chatter around it', () => {
    expect(parseCoachReply('{"move": "Nf3", "text": "Play Nf3."}', 3)).toEqual({ level: 3, move: 'Nf3', text: 'Play Nf3.' });
    expect(parseCoachReply('Sure! {"text": "Look for a check."} Good luck', 1)).toEqual({ level: 1, text: 'Look for a check.' });
  });
  it('returns null for a reply with no usable hint', () => {
    expect(parseCoachReply('', 1)).toBeNull();
    expect(parseCoachReply('I think you should attack.', 2)).toBeNull();
    expect(parseCoachReply('{"text": ""}', 1)).toBeNull();
  });
  it('keeps a move the coach gave at a lower level, so the verifier can refuse the leak', () => {
    expect(parseCoachReply('{"move": "Nf3", "text": "Look at the knight."}', 1)).toEqual({ level: 1, move: 'Nf3', text: 'Look at the knight.' });
  });
});

describe('A16 verifier: a hint must point at the board and keep to its level', () => {
  const p = () => byId.get('hanging-queen')!;
  const v = (h: Hint) => verifyHint(h, p().fen, { you: 'w', last: last(p()) });
  it('refuses a hint that only repeats the last move or says nothing checkable', () => {
    expect(v({ level: 1, text: "The opponent's last move was Qh4." }).ok).toBe(false);
    expect(v({ level: 1, text: 'Keep calm and think.' }).ok).toBe(false);
  });
  it('refuses a level 2 hint that names no piece of yours that can move', () => {
    expect(v({ level: 2, text: "Black's queen on h4 is not defended." }).ok).toBe(false);
    expect(v({ level: 2, text: 'Think about your rook on a1.' }).ok).toBe(false); // the rook cannot move
    expect(v({ level: 2, text: 'Think about your knight on f3.' })).toEqual({ ok: true });
  });
  it('checks the number in a material claim', () => {
    const k = byId.get('knight-fork')!;
    const f = k.facts; const diff = Math.abs(f.material.w - f.material.b);
    const word = f.material.w > f.material.b ? 'ahead' : 'behind';
    expect(verifyHint({ level: 1, text: `You are ${word} in material by ${diff}.` }, k.fen, { you: 'w' })).toEqual({ ok: true });
    expect(verifyHint({ level: 1, text: `You are ${word} in material by ${diff + 1}.` }, k.fen, { you: 'w' }).ok).toBe(false);
  });
  it('checks "is attacking": the piece must attack an enemy piece', () => {
    expect(v({ level: 1, text: 'Your knight on f3 is attacking.' })).toEqual({ ok: true }); // it attacks the queen and e5
    expect(v({ level: 1, text: 'Your bishop on c1 is attacking.' }).ok).toBe(false);
  });
});
