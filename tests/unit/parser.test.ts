// A03 — move parser: every fixtures/replies case gives the expected result.
import { describe, expect, it } from 'vitest';
import { parseReply, retryMessage } from '../../src/players/parser';
import { replies } from './fixtures';

describe('A03 move parser: fixture replies', () => {
  it('has at least 200 cases of every required kind', () => {
    expect(replies.length).toBeGreaterThanOrEqual(200);
    for (const k of ['clean_san', 'uci', 'san_with_chatter', 'two_moves', 'illegal', 'ambiguous', 'empty', 'wrong_side', 'instructions']) {
      expect(replies.some((r) => r.kind === k), k).toBe(true);
    }
  });
  it.each(replies.map((r) => [`${r.id} ${r.kind}`, r] as const))('%s', (_id, r) => {
    const got = parseReply(r.reply, r.fen);
    if (r.expect.ok) {
      expect(got, JSON.stringify(r.reply)).toMatchObject({ ok: true, san: r.expect.san });
      if (r.reason_contains && got.ok) expect(got.reason).toContain(r.reason_contains);
    } else {
      expect(got, JSON.stringify(r.reply)).toMatchObject({ ok: false, error: r.expect.error });
    }
  });
});

describe('A03 retry messages are specific and short', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  it('names the problem and the bad move', () => {
    const r = parseReply('Ke5', fen);
    expect(r.ok).toBe(false);
    const msg = retryMessage(r);
    expect(msg).toMatch(/Ke5/);
    expect(msg).toMatch(/not legal/i);
    expect(msg.split(/\s+/).length).toBeLessThanOrEqual(40);
  });
  it('distinguishes empty, no move, several moves and wrong side', () => {
    const msgs = ['', 'hello there', 'e4 or d4', 'Nf6'].map((t) => retryMessage(parseReply(t, fen)));
    expect(new Set(msgs).size).toBe(4);
    expect(msgs.every((m) => m.length > 0)).toBe(true);
  });
});
