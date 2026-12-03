// A02 — rules: legal moves + outcome for every fixture position, perft, PGN round-trip.
import { describe, expect, it } from 'vitest';
import { Board, START_FEN } from '../../src/game/rules';
import { fromPgn, toPgn } from '../../src/game/pgn';
import type { GameRecord } from '../../src/game/types';
import { makeRng, pick } from '../../src/util/rng';
import { perft, positions } from './fixtures';

function boardFor(p: (typeof positions)[number]): Board {
  if (p.moves) {
    const b = new Board(p.start_fen ?? START_FEN);
    for (const m of p.moves) expect(b.play(m), `replay ${m}`).not.toBeNull();
    return b;
  }
  return new Board(p.fen);
}

describe('A02 rules: fixture positions', () => {
  it('has at least 150 positions covering every special rule', () => {
    expect(positions.length).toBeGreaterThanOrEqual(150);
    for (const tag of ['castling', 'en_passant', 'promotion', 'underpromotion', 'checkmate', 'stalemate', 'repetition', 'fifty_move', 'insufficient']) {
      expect(positions.some((p) => p.tags.includes(tag)), tag).toBe(true);
    }
  });
  it.each(positions.map((p) => [p.id, p] as const))('%s: exact legal moves and outcome', (_id, p) => {
    const b = boardFor(p);
    expect(b.fen()).toBe(p.fen);
    expect(b.legal().map((m) => m.uci).sort()).toEqual(p.legal_uci);
    expect(b.legal().map((m) => m.san).sort()).toEqual(p.legal_san);
    expect(b.outcome()).toEqual(p.outcome);
  });
});

describe('A02 rules: perft', () => {
  it.each(perft.map((p) => [p.id, p] as const))('%s', (_id, p) => {
    const b = new Board(p.fen);
    for (const [d, n] of Object.entries(p.counts)) expect(b.perft(Number(d)), `depth ${d}`).toBe(n);
  });
});

describe('A02 PGN export/import round-trips', () => {
  it('round-trips 20 seeded random games with headers and result', () => {
    for (let g = 0; g < 20; g++) {
      const rng = makeRng(1000 + g);
      const b = new Board();
      const sans: string[] = [];
      for (let i = 0; i < 120 && !b.outcome().over; i++) {
        const m = pick(rng, b.legal());
        b.play(m.san);
        sans.push(m.san);
      }
      const out = b.outcome();
      const rec: GameRecord = {
        white: 'model:qwen2.5-0.5b', black: 'ladder:L1', startFen: START_FEN,
        moves: sans.map((san, i) => ({ ply: i + 1, san, uci: '', fenBefore: '', by: i % 2 ? 'black' : 'white' })),
        result: out.over ? out.result : '1/2-1/2',
        termination: out.over ? out.termination : 'adjudication_max_plies',
        metadata: { white: { model_id: 'qwen2.5-0.5b', sha256: 'ab'.repeat(32), seed: 7 }, black: { bot: 'L1' }, run: { app_version: '0.1.0' } },
      };
      const pgn = toPgn(rec);
      const back = fromPgn(pgn);
      expect(back.sans).toEqual(sans);
      expect(back.result).toBe(rec.result);
      expect(back.startFen).toBe(START_FEN);
      expect(back.headers.White).toBe('model:qwen2.5-0.5b');
      expect(back.headers.WhiteSha256).toBe('ab'.repeat(32));
      expect(back.headers.Termination).toBe(rec.termination);
    }
  });
  it('round-trips a game from a non-standard start position (SetUp/FEN)', () => {
    const fen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
    const rec: GameRecord = {
      white: 'a', black: 'b', startFen: fen,
      moves: [{ ply: 1, san: 'O-O', uci: 'e1g1', fenBefore: fen, by: 'white' }, { ply: 2, san: 'O-O-O', uci: 'e8c8', fenBefore: '', by: 'black' }],
      result: '*', termination: 'none', metadata: { white: {}, black: {}, run: {} },
    };
    const back = fromPgn(toPgn(rec));
    expect(back.startFen).toBe(fen);
    expect(back.sans).toEqual(['O-O', 'O-O-O']);
  });
});
