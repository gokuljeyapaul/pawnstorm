// A20 — reproducibility (host part): the result fingerprint covers every recorded setting and the
// moves and results, and leaves out timings; re-running a seeded 4-game benchmark gives identical
// PGNs and fingerprint, and changing any recorded setting changes it. The real-model half (same
// model file, settings and seed at temperature 0) is tests/slow/bench.test.ts.
import { describe, expect, it } from 'vitest';
import { openings } from './fixtures';
import { canonical, resultFingerprint } from '../../src/bench/fingerprint';
import { runTournament, type TournamentSettings } from '../../src/bench/tournament';
import { makeLadderPlayer } from '../../src/players/ladder-player';
import type { LadderLevel } from '../../src/players/ladder';
import { toPgn } from '../../src/game/pgn';
import type { GameRecord } from '../../src/game/types';

const game = (): GameRecord => ({
  white: 'model:a', black: 'ladder:L1', startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', opening: 'o01 Italian',
  moves: [{ ply: 1, san: 'e4', uci: 'e2e4', fenBefore: 'x', by: 'white', latencyMs: 120, attempts: [{ attempt: 1, raw: 'e4', parse: { ok: true, san: 'e4', uci: 'e2e4', reason: '' }, latencyMs: 120, temperature: 0, seed: 1 }] }],
  result: '1/2-1/2', termination: 'adjudication_max_plies',
  metadata: {
    white: { model_id: 'a', sha256: 'f'.repeat(64), quant: 'Q4_0', runtime: 'wllama', runtime_version: '2.3.1', threads: 4, temperature: 0, top_p: 1, seed: 1, max_tokens: 64, move_mode: 'listed', prompt_profile: 'v2', app_version: '0.4.0', device: 'Linux x86_64; 4 cores' },
    black: { ladder_level: 'L1', seed: 1500 },
    run: { game_index: 0, seed: 1000, max_plies: 200, move_mode: 'listed', illegal_policy: 'benchmark', opening: 'o01', wall_ms: 5321 },
  },
});
const settings = { players: ['model:a', 'ladder:L1'], gamesPerPair: 2, seed: 1, maxPlies: 200, mode: 'listed', policy: 'benchmark', openingStart: 0 };

describe('A20 result fingerprint', () => {
  it('canonical JSON sorts keys, so key order never changes the fingerprint', async () => {
    expect(canonical({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
    expect(await resultFingerprint({ ...settings }, [game()])).toBe(await resultFingerprint(Object.fromEntries(Object.entries(settings).reverse()), [game()]));
  });
  it('is a sha256 and is the same for the same settings and games', async () => {
    const a = await resultFingerprint(settings, [game()]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await resultFingerprint(settings, [game()])).toBe(a);
  });
  it('leaves out timings (latency, wall clock), which vary run to run', async () => {
    const a = await resultFingerprint(settings, [game()]);
    const g = game(); g.moves[0].latencyMs = 999; g.moves[0].attempts![0].latencyMs = 999; g.metadata.run.wall_ms = 1;
    expect(await resultFingerprint(settings, [g])).toBe(a);
  });
  it('changing any recorded model setting changes it (D10 keys)', async () => {
    const a = await resultFingerprint(settings, [game()]);
    const changes: Record<string, string | number> = { model_id: 'b', sha256: 'e'.repeat(64), quant: 'Q5_K_M', runtime: 'endpoint', runtime_version: '2.3.2', threads: 2, temperature: 0.1, top_p: 0.9, seed: 2, max_tokens: 32, move_mode: 'free', prompt_profile: 'v1', app_version: '0.4.1', device: 'other' };
    for (const [k, v] of Object.entries(changes)) {
      const g = game(); g.metadata.white[k] = v;
      expect(await resultFingerprint(settings, [g]), k).not.toBe(a);
    }
  });
  it('changing any tournament or run setting, a move, or the result changes it', async () => {
    const a = await resultFingerprint(settings, [game()]);
    for (const [k, v] of Object.entries({ gamesPerPair: 4, seed: 2, maxPlies: 100, mode: 'free', policy: 'casual', openingStart: 1 })) {
      expect(await resultFingerprint({ ...settings, [k]: v }, [game()]), k).not.toBe(a);
    }
    for (const [k, v] of Object.entries({ seed: 1001, max_plies: 100, illegal_policy: 'casual', opening: 'o02' })) {
      const g = game(); g.metadata.run[k] = v;
      expect(await resultFingerprint(settings, [g]), `run.${k}`).not.toBe(a);
    }
    const m = game(); m.moves[0].uci = 'd2d4'; m.moves[0].san = 'd4';
    expect(await resultFingerprint(settings, [m])).not.toBe(a);
    const r = game(); r.result = '1-0';
    expect(await resultFingerprint(settings, [r])).not.toBe(a);
  });
});

describe('A20 re-running a seeded 4-game benchmark reproduces it (ladder bots)', () => {
  const s: TournamentSettings = { players: ['ladder:L1', 'ladder:L2'], gamesPerPair: 4, openings, openingStart: 5, seed: 42, maxPlies: 80, mode: 'listed', policy: 'benchmark' };
  const make = async (spec: string, seed: number) => makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
  it('identical PGNs, results and fingerprint; a different seed gives a different fingerprint', async () => {
    const a = await runTournament(s, { makePlayer: make, run: { date: '2026.12.05' } });
    const b = await runTournament(s, { makePlayer: make, run: { date: '2026.12.05' } });
    expect(a.games).toHaveLength(4);
    expect(b.games.map(toPgn)).toEqual(a.games.map(toPgn));
    expect(b.games.map((g) => g.result)).toEqual(a.games.map((g) => g.result));
    expect(b.fingerprint).toBe(a.fingerprint);
    const c = await runTournament({ ...s, seed: 43 }, { makePlayer: make, run: { date: '2026.12.05' } });
    expect(c.fingerprint).not.toBe(a.fingerprint);
  });
});
