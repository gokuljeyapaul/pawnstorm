// A03 (retries) and A07 (prompt) — a model turn against a scripted runtime: retries must give
// the model a real second chance (seeded resampling at the profile's retry temperature, so a
// greedy model does not repeat the same rejected move), stay reproducible, and be recorded.
import { describe, expect, it } from 'vitest';
import { makeModelPlayer } from '../../src/players/model-player';
import { buildMessages, PROMPT_PROFILE_VERSION, type ChatMessage } from '../../src/players/prompt';
import type { ChatOptions, Runtime } from '../../src/runtimes/types';
import { Board, START_FEN } from '../../src/game/rules';
import { loadJson } from './fixtures';

function scripted(replies: string[]) {
  const calls: { messages: ChatMessage[]; o: ChatOptions }[] = [];
  const rt: Runtime = {
    info: () => ({ runtime: 'fake', runtimeVersion: '0', threads: 1, multithread: false, nCtx: 2048, nCtxTrain: 2048, supportsGrammar: true, chatTemplate: null }),
    chat: async (messages, o) => { calls.push({ messages, o }); return { text: replies[Math.min(calls.length - 1, replies.length - 1)], finish: 'stop', latencyMs: 1 }; },
    countTokens: async (ms) => Math.ceil(ms.map((m) => m.content).join('').length / 3),
    unload: async () => {},
  };
  return { rt, calls };
}

const player = (rt: Runtime, policy: 'casual' | 'benchmark' = 'benchmark') => makeModelPlayer({
  model: { id: 'fake', name: 'Fake', file: 'f.gguf', sha256: '0'.repeat(64), quant: 'Q4_0', verified: true },
  runtime: rt, sampling: { temperature: 0, top_p: 1, seed: 7, max_tokens: 48, retry_temperature: 0.8 },
  contextLength: 2048, mode: 'listed', policy, maxRetries: 2, answerTimeoutMs: 1000, appVersion: 't', device: 'test', seed: 1,
});

const ctx = () => { const b = new Board(); return { fen: START_FEN, history: [], legal: b.legal(), ply: 0 }; };

describe('A03 retries resample instead of repeating the greedy answer', () => {
  it('attempt 1 uses the profile temperature; retries use retry_temperature with distinct, fixed seeds', async () => {
    const { rt, calls } = scripted(['Move: Bb5', 'Move: Ke2x', 'Move: e4']);
    const p = await player(rt).propose(ctx());
    expect(p.san).toBe('e4');
    expect(calls.map((c) => c.o.sampling.temperature)).toEqual([0, 0.8, 0.8]);
    const seeds = calls.map((c) => c.o.sampling.seed);
    expect(new Set(seeds).size).toBe(3);
    const again = scripted(['Move: Bb5', 'Move: Ke2x', 'Move: e4']);
    await player(again.rt).propose(ctx());
    expect(again.calls.map((c) => c.o.sampling.seed)).toEqual(seeds);
  });
  it('the game record keeps the sampling used for each attempt', async () => {
    const { rt } = scripted(['Move: Bb5', 'Move: e4']);
    const p = await player(rt).propose(ctx());
    expect(p.attempts?.map((a) => a.temperature)).toEqual([0, 0.8]);
  });
  it('metadata records retry_temperature and the prompt profile', () => {
    const { rt } = scripted(['Move: e4']);
    const md = player(rt).metadata();
    expect(md.retry_temperature).toBe(0.8);
    expect(md.prompt_profile).toBe(PROMPT_PROFILE_VERSION);
  });
});

describe('A07 prompt profile v2 puts the choice last', () => {
  const p = { fen: START_FEN, history: ['e4', 'e5'].slice(0, 0), mode: 'listed' as const, legalSan: new Board().legal().map((m) => m.san) };
  it('is profile v2 and every chat preset uses it (chess-token presets use their own protocol)', () => {
    expect(PROMPT_PROFILE_VERSION).toBe('v2');
    for (const prof of loadJson<{ profiles: { promptProfile: string; protocol?: string; sampling: { retry_temperature?: number } }[] }>('config/models.json').profiles.filter((p) => p.protocol !== 'chess-tokens')) {
      expect(prof.promptProfile).toBe('v2');
      expect(prof.sampling.retry_temperature).toBeGreaterThan(0);
    }
  });
  it('the legal-move list is the last block of the prompt and asks to copy one move exactly', () => {
    const user = buildMessages(p).at(-1)!.content;
    const last = user.split('\n\n').at(-1)!;
    expect(last).toMatch(/legal moves/i);
    expect(last).toMatch(/exactly one/i);
    for (const s of p.legalSan) expect(last).toContain(s);
  });
  it('a retry names the rejected move after the list and asks for a different one', () => {
    const user = buildMessages({ ...p, lastError: 'Bb5 is not legal in this position.' }).at(-1)!.content;
    expect(user.indexOf('Bb5 is not legal')).toBeGreaterThan(user.lastIndexOf('Nh3'));
    expect(user).toMatch(/different move/i);
  });
});
