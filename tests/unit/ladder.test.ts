// A06 — ladder bots: L0 uniform legal, L1 best immediate material, L2/L3 mates, L3 >= 70% vs L1.
import { describe, expect, it } from 'vitest';
import { ladderMove } from '../../src/players/ladder';
import { makeLadderPlayer } from '../../src/players/ladder-player';
import { playGame } from '../../src/game/controller';
import { Board } from '../../src/game/rules';
import { makeRng } from '../../src/util/rng';
import { mates, openings, perft, positions } from './fixtures';
import { FastBoard } from '../../src/players/engine';

const uciOf = (fen: string, san: string) => new Board(fen).legal().find((m) => m.san === san)?.uci;

describe('A06 L0 random mover', () => {
  it('only plays legal moves on every fixture position', () => {
    const rng = makeRng(42);
    for (const p of positions.filter((x) => !x.outcome.over && !x.moves)) {
      for (let i = 0; i < 5; i++) expect(p.legal_san).toContain(ladderMove('L0', p.fen, rng));
    }
  });
  it('chooses uniformly (chi-square, 20 moves x 1000 draws, p > 0.001)', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const rng = makeRng(7);
    const counts = new Map<string, number>();
    const N = 20000;
    for (let i = 0; i < N; i++) { const m = ladderMove('L0', fen, rng); counts.set(m, (counts.get(m) ?? 0) + 1); }
    expect(counts.size).toBe(20);
    const e = N / 20;
    const chi = [...counts.values()].reduce((s, c) => s + (c - e) ** 2 / e, 0);
    expect(chi).toBeLessThan(43.82); // chi-square critical value, 19 dof, p = 0.001
  });
});

describe('A06 L1 greedy', () => {
  it('always takes the best immediate material (oracle set) on every fixture position', () => {
    const rng = makeRng(11);
    for (const p of positions.filter((x) => !x.outcome.over && !x.moves)) {
      const san = ladderMove('L1', p.fen, rng);
      expect(p.greedy_best_uci, `${p.id} ${san}`).toContain(uciOf(p.fen, san));
    }
  });
});

describe('A06 L2/L3 find mates', () => {
  const m1 = mates.filter((m) => m.mate_in === 1);
  const m2 = mates.filter((m) => m.mate_in === 2);
  it('has mate fixtures', () => { expect(m1.length).toBeGreaterThanOrEqual(10); expect(m2.length).toBeGreaterThanOrEqual(5); });
  it.each(m1.map((m) => [m.id, m] as const))('L2 and L3 mate in 1: %s', (_id, m) => {
    expect(m.solutions_uci).toContain(uciOf(m.fen, ladderMove('L2', m.fen, makeRng(1))));
    expect(m.solutions_uci).toContain(uciOf(m.fen, ladderMove('L3', m.fen, makeRng(1))));
  });
  it.each(m2.map((m) => [m.id, m] as const))('L3 mate in 2: %s', (_id, m) => {
    expect(m.solutions_uci).toContain(uciOf(m.fen, ladderMove('L3', m.fen, makeRng(1))));
  });
});

describe('A06 L3 vs L1 over 40 games (20 openings, colours swapped)', () => {
  it('L3 scores at least 70%', async () => {
    let score = 0;
    for (let i = 0; i < 20; i++) {
      for (const l3White of [true, false]) {
        const l3 = makeLadderPlayer('L3', 100 + i);
        const l1 = makeLadderPlayer('L1', 200 + i);
        const rec = await playGame({ white: l3White ? l3 : l1, black: l3White ? l1 : l3, opening: openings[i], maxPlies: 200 });
        const s = rec.result === '1/2-1/2' ? 0.5 : (rec.result === '1-0') === l3White ? 1 : 0;
        score += s;
      }
    }
    expect(score / 40).toBeGreaterThanOrEqual(0.7);
  }, 1_200_000);
});

describe('A06 the bots\' internal move generator matches perft', () => {
  it.each(perft.map((p) => [p.id, p] as const))('%s', (_id, p) => {
    const fb = new FastBoard(p.fen);
    for (const [d, n] of Object.entries(p.counts)) if (Number(d) <= 3) expect(fb.perft(Number(d)), `depth ${d}`).toBe(n);
  });
  it('legal moves match the oracle on every fixture position', () => {
    for (const p of positions.filter((x) => !x.moves)) expect(new FastBoard(p.fen).legal().map((m) => new FastBoard(p.fen).uci(m)).sort()).toEqual(p.legal_uci);
  });
});
