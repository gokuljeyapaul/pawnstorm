// A03 — retries carry the error; casual policy plays a flagged random legal move;
// benchmark policy forfeits; every attempt is in the game record.
// A07 (caps) — token and time caps trigger the illegal-move policy.
import { describe, expect, it } from 'vitest';
import { runModelTurn } from '../../src/players/turn';
import { playGame } from '../../src/game/controller';
import { Board, START_FEN } from '../../src/game/rules';
import type { ModelReply, Player } from '../../src/players/types';
import { makeLadderPlayer } from '../../src/players/ladder-player';
import { makeRng } from '../../src/util/rng';

const reply = (text: string, finish: ModelReply['finish'] = 'stop'): ModelReply => ({ text, finish, latencyMs: 5 });

describe('A03 model turn: retries and illegal-move policy', () => {
  it('accepts a legal first reply with its reason and one attempt', async () => {
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'casual', maxRetries: 2, rng: makeRng(1),
      ask: async () => reply('Move: e4\nReason: grab the centre') });
    expect(p.san).toBe('e4');
    expect(p.reason).toContain('grab the centre');
    expect(p.flagged).toBeFalsy();
    expect(p.attempts).toHaveLength(1);
  });
  it('retries with the specific error and succeeds on attempt 2', async () => {
    const seen: (string | null)[] = [];
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'casual', maxRetries: 2, rng: makeRng(1),
      ask: async (attempt, lastError) => { seen.push(lastError); return reply(attempt === 1 ? 'Ke5' : 'Nf3'); } });
    expect(p.san).toBe('Nf3');
    expect(seen[0]).toBeNull();
    expect(seen[1]).toMatch(/Ke5/);
    expect(p.attempts?.map((a) => a.parse.ok)).toEqual([false, true]);
  });
  it('casual: after 2 retries plays a flagged random legal move, all 3 attempts logged', async () => {
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'casual', maxRetries: 2, rng: makeRng(9),
      ask: async () => reply('I like turtles') });
    expect(p.flagged).toBe(true);
    expect(p.forfeit).toBeFalsy();
    expect(new Board().legal().map((m) => m.san)).toContain(p.san);
    expect(p.attempts).toHaveLength(3);
    expect(p.attempts?.every((a) => !a.parse.ok)).toBe(true);
  });
  it('benchmark: after 2 retries the model forfeits', async () => {
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'benchmark', maxRetries: 2, rng: makeRng(9),
      ask: async () => reply('Qxh7') });
    expect(p.forfeit).toBe(true);
    expect(p.flagged).toBeFalsy();
    expect(p.attempts).toHaveLength(3);
  });
  it('A07: a time cap applies the illegal-move policy at once', async () => {
    let calls = 0;
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'casual', maxRetries: 2, rng: makeRng(3),
      ask: async () => { calls++; return reply('', 'timeout'); } });
    expect(calls).toBe(1);
    expect(p.flagged).toBe(true);
    expect(p.attempts?.[0].parse).toMatchObject({ ok: false, error: 'cap_time' });
  });
  it('A07: a token cap with no complete move applies the policy at once (benchmark forfeits)', async () => {
    let calls = 0;
    const p = await runModelTurn({ fen: START_FEN, history: [], mode: 'listed', policy: 'benchmark', maxRetries: 2, rng: makeRng(3),
      ask: async () => { calls++; return reply('Let me think about this very carefully, the position', 'length'); } });
    expect(calls).toBe(1);
    expect(p.forfeit).toBe(true);
    expect(p.attempts?.[0].parse).toMatchObject({ ok: false, error: 'cap_tokens' });
  });
});

describe('A03 game record keeps every attempt', () => {
  it('a scripted model that is illegal once per move shows both attempts per move, and benchmark forfeit ends the game', async () => {
    let n = 0;
    const scripted: Player = {
      id: 'model:scripted', kind: 'model', metadata: () => ({ model_id: 'scripted' }),
      async propose(ctx) {
        n++;
        if (n === 3) {
          return runModelTurn({ fen: ctx.fen, history: ctx.history, mode: 'listed', policy: 'benchmark', maxRetries: 2, rng: makeRng(1), ask: async () => reply('nonsense') });
        }
        let a = 0;
        return runModelTurn({ fen: ctx.fen, history: ctx.history, mode: 'listed', policy: 'benchmark', maxRetries: 2, rng: makeRng(1),
          ask: async () => reply(a++ === 0 ? 'Ke5' : ctx.legal[0].san) });
      },
    };
    const rec = await playGame({ white: scripted, black: makeLadderPlayer('L0', 5), maxPlies: 200 });
    const whiteMoves = rec.moves.filter((m) => m.by === 'white');
    expect(whiteMoves).toHaveLength(2);
    for (const m of whiteMoves) expect(m.attempts?.map((a) => a.raw)).toEqual(['Ke5', expect.any(String)]);
    expect(rec.result).toBe('0-1');
    expect(rec.termination).toBe('forfeit_illegal');
    expect(rec.forfeit?.by).toBe('w');
    expect(rec.forfeit?.attempts.map((a) => a.raw)).toEqual(['nonsense', 'nonsense', 'nonsense']);
  });
});
