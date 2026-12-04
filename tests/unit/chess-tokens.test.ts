// A04/A05 support — the chess-token protocol for chess-native SLMs (LFM2.5-230M-Chess):
// the position encoding the model reads (layout confirmed by measurement, tools/probe_lfm.ts),
// and a player that lets the model pick among legal moves only (D6 `constrained`), fails closed,
// and records what it did.
import { describe, expect, it } from 'vitest';
import { encodePosition, makeTokenChessPlayer, CHESS_TOKENS_PROFILE, type TokenRuntime } from '../../src/players/chess-tokens';
import { Board, START_FEN } from '../../src/game/rules';

const tokens = (s: string): string[] => s.match(/<[^>]+>/g) ?? [];

describe('A04 chess-token encoding', () => {
  it('starts with <|pos|>, lists 64 squares from a8 to h1, then side, castling, en passant, halfmove clock, repetitions', () => {
    const t = tokens(encodePosition({ fen: START_FEN, uciHistory: [], repetitions: 0 }));
    expect(t[0]).toBe('<|pos|>');
    expect(t.slice(1, 9)).toEqual(['<c:r>', '<c:n>', '<c:b>', '<c:q>', '<c:k>', '<c:b>', '<c:n>', '<c:r>']);
    expect(t.slice(57, 65)).toEqual(['<c:R>', '<c:N>', '<c:B>', '<c:Q>', '<c:K>', '<c:B>', '<c:N>', '<c:R>']);
    expect(t.slice(65, 70)).toEqual(['<stm:w>', '<cast:KQkq>', '<ep:->', '<hm:0>', '<rep:0>']);
    expect(t.at(-1)).toBe('<|eval|>');
  });
  it('keeps the last 8 plies as move tokens after <|hist|>; en passant gives the file; clock capped at 25', () => {
    const b = new Board();
    const ucis = ['e2e4', 'g8f6', 'e4e5', 'b8c6', 'g1f3', 'a7a6', 'b1c3', 'h7h6', 'd2d4', 'd7d5'];
    for (const u of ucis) b.play(u);
    const t = tokens(encodePosition({ fen: b.fen(), uciHistory: ucis, repetitions: 1 }));
    const h = t.indexOf('<|hist|>');
    expect(t.slice(h + 1, h + 9)).toEqual(ucis.slice(-8).map((u) => `<m:${u}>`));
    expect(t).toContain('<ep:d>');
    expect(t).toContain('<rep:1>');
    expect(t.length).toBe(1 + 64 + 5 + 1 + 8 + 1);
    const late = tokens(encodePosition({ fen: '8/8/8/4k3/8/8/4K3/7R w - - 61 90', uciHistory: [], repetitions: 3 }));
    expect(late).toContain('<hm:25>');
    expect(late).toContain('<rep:2>');
  });
});

// A scripted runtime: token ids are positions in a fake vocabulary; the "model" prefers the
// highest-ranked token in `preference` that survives the logit bias. Like llama.cpp, it reports
// the chosen token's id only when logprobs were requested.
function fakeRuntime(preference: (prompt: string) => string[]) {
  const vocab: string[] = [];
  const id = (t: string) => { let i = vocab.indexOf(t); if (i < 0) { vocab.push(t); i = vocab.length - 1; } return i + 1000; };
  const calls: { prompt: string; bias?: Record<string, number> }[] = [];
  const rt: TokenRuntime = {
    info: () => ({ runtime: 'fake', runtimeVersion: '0', threads: 1, multithread: false, nCtx: 256 }),
    tokenize: async (text) => tokens(text).map(id),
    complete: async (prompt, o) => {
      calls.push({ prompt, bias: o.logit_bias });
      const pref = preference(prompt).map(id);
      const pick = o.logit_bias ? pref.find((p) => String(p) in o.logit_bias!) ?? pref[0] : pref[0];
      return { logprobs: o.logprobs ? { content: [{ id: pick, top_logprobs: [{ id: pick, logprob: -0.1 }] }] } : null, latencyMs: 1 };
    },
  };
  return { rt, calls };
}
const model = { id: 'lfm', name: 'LFM', file: 'x.gguf', sha256: '1'.repeat(64), quant: 'Q5_K_M', verified: true };
const ctx = (fen = START_FEN) => { const b = new Board(fen); return { fen, history: [], legal: b.legal(), ply: 1, uciHistory: [], repetitions: 0 }; };

describe('A04 chess-token player plays only legal moves (constrained)', () => {
  it('asks for the value, then the move with every legal move token (and only those) boosted', async () => {
    const { rt, calls } = fakeRuntime((p) => (p.endsWith('<|eval|>') ? ['<v:40>'] : ['<m:e2e5>', '<m:g1f3>']));
    const p = await makeTokenChessPlayer({ model, runtime: rt, policy: 'benchmark', appVersion: 't', device: 'test', seed: 1 }).propose(ctx());
    expect(p.san).toBe('Nf3');
    expect(calls).toHaveLength(2);
    expect(calls[1].prompt.endsWith('<v:40><|bestmove|>')).toBe(true);
    expect(Object.keys(calls[1].bias!)).toHaveLength(20);
    expect(p.reason).toMatch(/63%/); // <v:40> = win probability in [40/64, 41/64)
    expect(p.attempts?.[0].parse.ok).toBe(true);
  });
  it('fails closed: a non-legal token under benchmark policy forfeits; casual plays a flagged random legal move', async () => {
    const bad = () => fakeRuntime((p) => (p.endsWith('<|eval|>') ? ['<v:32>'] : ['<m:a1a8>']));
    const rtB = bad().rt; rtB.complete = (async (prompt: string) => ({ logprobs: { content: [{ id: prompt.endsWith('<|eval|>') ? 1 : 999999 }] }, latencyMs: 1 })) as TokenRuntime['complete'];
    const f = await makeTokenChessPlayer({ model, runtime: rtB, policy: 'benchmark', appVersion: 't', device: 'test', seed: 1 }).propose(ctx());
    expect(f.forfeit).toBe(true);
    const c = await makeTokenChessPlayer({ model, runtime: rtB, policy: 'casual', appVersion: 't', device: 'test', seed: 1 }).propose(ctx());
    expect(c.flagged).toBe(true);
    expect(new Board().legal().map((m) => m.san)).toContain(c.san);
  });
  it('records D10 metadata with the chess-token profile and constrained move mode', () => {
    const { rt } = fakeRuntime(() => ['<v:32>']);
    const md = makeTokenChessPlayer({ model, runtime: rt, policy: 'benchmark', appVersion: 't', device: 'test', seed: 1 }).metadata();
    expect(md).toMatchObject({ model_id: 'lfm', sha256: '1'.repeat(64), quant: 'Q5_K_M', prompt_profile: CHESS_TOKENS_PROFILE, move_mode: 'constrained', temperature: 0, illegal_policy: 'benchmark', runtime: 'fake' });
  });
});
