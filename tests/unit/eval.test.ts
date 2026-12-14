// A39 — the engine update and "who's ahead": the built-in engine searches with the additions measured
// in gambit (G3), and evaluates a position from White's side, mates as moves to mate. Real network,
// real engine code (the same EngineCore the app's worker runs).
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EngineCore, EVAL_NODES, SEARCH_EXT_NAME, makeEnginePlayer, toEval } from '../../src/players/gambit/engine';
import { MATE } from '../../src/players/gambit/fast-engine';
import { evalText, whiteShare } from '../../src/app/eval-bar';
import copy from '../../src/copy.json';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const QUEEN_UP_W = 'rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3';
const QUEEN_UP_B = 'rnb1kbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 3';
const WHITE_MATES = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
const BLACK_MATES = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1';

let core: EngineCore;
beforeAll(async () => {
  const buf = readFileSync(path.join(ROOT, 'src/players/gambit/gambit-g15-xxl.bin'));
  core = await EngineCore.create(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
});

describe('A39 who\'s ahead: the engine\'s evaluation', () => {
  it('A39 eval: the start position is about even', async () => {
    const e = await core.evaluate(START, []);
    expect(e.fen).toBe(START);
    expect(e.mate).toBeNull();
    expect(Math.abs(e.cp)).toBeLessThan(80);
    expect(e.nodes).toBeLessThanOrEqual(EVAL_NODES + 2000);
    expect(e.depth).toBeGreaterThanOrEqual(4);
  });
  it('A39 eval: a queen up is a clear lead for White, whichever side is to move', async () => {
    const w = await core.evaluate(QUEEN_UP_W, []);
    const b = await core.evaluate(QUEEN_UP_B, []);
    expect(w.cp).toBeGreaterThan(400);
    expect(b.cp).toBeGreaterThan(400);
    expect(whiteShare(w)).toBeGreaterThan(0.8);
    expect(evalText(w)).toMatch(/^White is ahead by \d+\.\d pawns$/);
  });
  it('A39 eval: a mate in one shows as a mate for the side that delivers it', async () => {
    const w = await core.evaluate(WHITE_MATES, []);
    const b = await core.evaluate(BLACK_MATES, []);
    expect(w.mate).toBe(1);
    expect(b.mate).toBe(-1);
    expect(whiteShare(w)).toBe(1);
    expect(whiteShare(b)).toBe(0);
    expect(evalText(w)).toBe(copy.game.eval_mate_white.replace('{n}', '1'));
    expect(evalText(b)).toBe(copy.game.eval_mate_black.replace('{n}', '1'));
  });
  it('A39 eval: scores turn to White\'s side and mates count moves, not plies', () => {
    expect(toEval(START, 120, 5, 100).cp).toBe(120);
    expect(toEval(QUEEN_UP_B, 120, 5, 100).cp).toBe(-120);
    expect(toEval(START, MATE - 3, 3, 10).mate).toBe(2);
    expect(toEval(QUEEN_UP_B, MATE - 1, 1, 10).mate).toBe(-1);
  });
  it('A39 eval: within a quarter of a pawn reads as even, and a sliver of each side always shows', () => {
    expect(evalText({ cp: 20, mate: null })).toBe(copy.game.eval_even);
    expect(evalText({ cp: -150, mate: null })).toBe('Black is ahead by 1.5 pawns');
    expect(whiteShare({ cp: 5000, mate: null })).toBeLessThan(1);
    expect(whiteShare({ cp: -5000, mate: null })).toBeGreaterThan(0);
    expect(whiteShare({ cp: 0, mate: null })).toBe(0.5);
  });
});

describe('A39 engine update: the search additions measured in gambit', () => {
  it('A39 engine: plays and records the recommended additions (asp+rfp+fut+lmp+delta, and seeq from A40)', async () => {
    expect(SEARCH_EXT_NAME).toBe('asp+rfp+fut+lmp+delta+seeq');
    const p = makeEnginePlayer((game, ctx, budget) => core.move(game, ctx.fen, ctx.uciHistory, budget), { level: 'medium', nodes: 20_000, timeMs: null, threads: 1 });
    expect(p.metadata().engine_search_ext).toBe('asp+rfp+fut+lmp+delta+seeq');
    expect(String(p.metadata().bot_description)).toMatch(/asp\+rfp\+fut\+lmp\+delta/);
  });
  it('A39 engine: a search with the additions finds the mate in one', async () => {
    const r = await core.move(99, WHITE_MATES, [], { level: null, nodes: 20_000, timeMs: null, threads: 1 });
    expect(r.uci).toBe('d1d8');
  });
});
