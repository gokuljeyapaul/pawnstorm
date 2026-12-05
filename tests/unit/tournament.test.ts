// A19 — tournaments: round-robin with colours swapped over the opening suite; standings and
// Bradley–Terry ratings with 95% CIs match a reference computation (tools/gen_tournament_fixtures.py,
// numpy, independent of src/bench/) on fixture results; ratings are hidden below the minimum game count.
import { describe, expect, it } from 'vitest';
import { loadJson, openings } from './fixtures';
import { playerStats, runTournament, schedule, standings, tournamentRatings, type TournamentSettings } from '../../src/bench/tournament';
import { makeLadderPlayer } from '../../src/players/ladder-player';
import type { LadderLevel } from '../../src/players/ladder';
import type { GameRecord } from '../../src/game/types';

interface RefRating { player: string; games: number; score: number; shown: boolean; rating: number | null; ci95: [number, number] | null; anchor?: boolean; unbounded?: 'above' | 'below' | 'not comparable' }
interface RefCase { name: string; games_per_pair: number; games: { white: string; black: string; score: number }[]; standings: { player: string; games: number; points: number; wins: number; draws: number; losses: number }[]; anchor: string; ratings: RefRating[] }
const ref = loadJson<{ min_games: number; min_opponents: number; cases: RefCase[] }>('fixtures/tournament/reference.json');

const base: TournamentSettings = { players: ['ladder:L0', 'ladder:L1', 'ladder:L2', 'preset:x'], gamesPerPair: 4, openings, openingStart: 3, seed: 7, maxPlies: 200, mode: 'listed', policy: 'benchmark' };

describe('A19 round-robin schedule', () => {
  const pairs = schedule(base);
  it('every pairing plays gamesPerPair games: n(n-1)/2 pairings', () => {
    expect(pairs).toHaveLength(6 * 4);
    const per = new Map<string, number>();
    for (const p of pairs) { const k = [p.white, p.black].sort().join(' v '); per.set(k, (per.get(k) ?? 0) + 1); }
    expect(per.size).toBe(6);
    for (const n of per.values()) expect(n).toBe(4);
  });
  it('colours are swapped: each player has white in half its games against each opponent', () => {
    for (const a of base.players) for (const b of base.players) {
      if (a === b) continue;
      expect(pairs.filter((p) => p.white === a && p.black === b), `${a} white vs ${b}`).toHaveLength(2);
    }
  });
  it('each opening of a pairing is played once with each colour, taken in order from the suite', () => {
    const byPair = new Map<string, typeof pairs>();
    for (const p of pairs) { const k = [p.white, p.black].sort().join(' v '); byPair.set(k, [...(byPair.get(k) ?? []), p]); }
    for (const games of byPair.values()) {
      const ids = new Map<string, Set<string>>();
      for (const g of games) { expect(g.opening).not.toBeNull(); ids.set(g.opening!.id, (ids.get(g.opening!.id) ?? new Set()).add(g.white)); }
      expect(ids.size).toBe(2);
      for (const whites of ids.values()) expect(whites.size).toBe(2);
    }
    expect(pairs[0].opening!.id).toBe(openings[3].id);
  });
  it('seeds are deterministic and distinct per game, and the schedule is the same every time', () => {
    expect(new Set(pairs.map((p) => p.seed)).size).toBe(pairs.length);
    expect(schedule(base)).toEqual(pairs);
    expect(schedule({ ...base, seed: 8 }).map((p) => p.seed)).not.toEqual(pairs.map((p) => p.seed));
  });
  it('refuses an odd number of games per pair (colours could not be swapped) and fewer than two players', () => {
    expect(() => schedule({ ...base, gamesPerPair: 3 })).toThrow(/even/);
    expect(() => schedule({ ...base, players: ['ladder:L0'] })).toThrow(/two/);
    expect(() => schedule({ ...base, players: ['ladder:L0', 'ladder:L0'] })).toThrow(/twice/);
  });
});

describe('A19 standings and ratings match the reference computation', () => {
  for (const c of ref.cases) {
    it(`${c.name}: standings (points, wins, draws, losses) in order`, () => {
      expect(standings(c.games)).toEqual(c.standings);
    });
    it(`${c.name}: Bradley–Terry ratings and 95% intervals within 0.5 points, anchor ${c.anchor}`, () => {
      const got = tournamentRatings(c.games);
      expect(got.map((r) => r.player).sort()).toEqual(c.ratings.map((r) => r.player).sort());
      for (const want of c.ratings) {
        const r = got.find((x) => x.player === want.player)!;
        expect(r.games, want.player).toBe(want.games);
        expect(r.score, want.player).toBeCloseTo(want.score, 9);
        if (want.rating === null) {
          expect(r.rating, want.player).toBeNull();
          expect(r.ci95).toBeNull();
          expect(r.note, want.player).toMatch({ above: /won every game/, below: /lost every game/, 'not comparable': /not comparable/ }[want.unbounded!]);
          continue;
        }
        expect(Math.abs(r.rating! - want.rating), `${want.player} rating ${r.rating} vs ${want.rating}`).toBeLessThan(0.5);
        expect(r.ci95, want.player).not.toBeNull();
        expect(Math.abs(r.ci95![0] - want.ci95![0]), `${want.player} ci low`).toBeLessThan(0.5);
        expect(Math.abs(r.ci95![1] - want.ci95![1]), `${want.player} ci high`).toBeLessThan(0.5);
      }
    });
    it(`${c.name}: a rating is shown only with >= ${ref.min_games} games against >= ${ref.min_opponents} opponents`, () => {
      const got = tournamentRatings(c.games);
      for (const want of c.ratings) expect(got.find((x) => x.player === want.player)!.shown, want.player).toBe(want.shown);
    });
  }
  it('the too-few-games case hides every rating', () => {
    expect(tournamentRatings(ref.cases.find((c) => c.name === 'too-few-games')!.games).every((r) => !r.shown)).toBe(true);
  });
});

describe('A19 a tournament runs end to end (ladder bots, seeded)', () => {
  const s: TournamentSettings = { ...base, players: ['ladder:L0', 'ladder:L1', 'ladder:L2'], gamesPerPair: 2, maxPlies: 60 };
  const make = async (spec: string, seed: number) => makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
  it('plays every scheduled game, reports standings, ratings and per-player stats, and is complete', async () => {
    const seen: number[] = [];
    const r = await runTournament(s, { makePlayer: make, onGame: (p) => seen.push(p.games.length) });
    expect(r.complete).toBe(true);
    expect(r.games).toHaveLength(6);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.standings.reduce((a, x) => a + x.points, 0)).toBe(6);
    expect(r.standings.map((x) => x.player).sort()).toEqual(s.players.slice().sort());
    expect(r.ratings).toHaveLength(3);
    expect(r.stats.map((x) => x.player).sort()).toEqual(s.players.slice().sort());
    expect(r.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    for (const g of r.games) {
      expect(g.metadata.run.tournament_seed).toBe(7);
      expect(g.metadata.run.games_per_pair).toBe(2);
      expect(g.moves.length).toBeLessThanOrEqual(60);
    }
  });
  it('stopping early keeps the finished games and marks the result incomplete', async () => {
    const ac = new AbortController();
    const r = await runTournament(s, { makePlayer: make, signal: ac.signal, onGame: (p) => { if (p.games.length === 2) ac.abort(); } });
    expect(r.complete).toBe(false);
    expect(r.games).toHaveLength(2);
  });
});

describe('A19 a stopped tournament can be resumed', () => {
  const s: TournamentSettings = { ...base, players: ['ladder:L0', 'ladder:L1', 'ladder:L2'], gamesPerPair: 2, maxPlies: 60 };
  const make = async (spec: string, seed: number) => makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
  it('playing in chunks of 2 gives the same games, standings and fingerprint as one run', async () => {
    const whole = await runTournament(s, { makePlayer: make });
    let part = await runTournament(s, { makePlayer: make, maxGames: 2 });
    expect(part.complete).toBe(false);
    while (!part.complete) part = await runTournament(s, { makePlayer: make, maxGames: 2, resume: part });
    expect(part.games.map((g) => g.moves.map((m) => m.uci))).toEqual(whole.games.map((g) => g.moves.map((m) => m.uci)));
    expect(part.standings).toEqual(whole.standings);
    expect(part.fingerprint).toBe(whole.fingerprint);
  });
  it('refuses games that are out of schedule order', async () => {
    const whole = await runTournament(s, { makePlayer: make });
    await expect(runTournament(s, { makePlayer: make, resume: { ...whole, games: whole.games.slice(1, 3) } })).rejects.toThrow(/schedule/);
  });
});

describe('A19 per-player illegal-move rate and speed', () => {
  const g = (white: string, black: string, moves: Partial<GameRecord['moves'][number]>[], forfeit?: 'w' | 'b'): GameRecord => ({
    white, black, startFen: '', moves: moves.map((m, i) => ({ ply: i + 1, san: 'x', uci: 'x', fenBefore: '', by: i % 2 ? 'black' : 'white', ...m })) as GameRecord['moves'],
    result: forfeit ? (forfeit === 'w' ? '0-1' : '1-0') : '1/2-1/2', termination: forfeit ? 'forfeit_illegal' : 'adjudication_max_plies',
    forfeit: forfeit ? { by: forfeit, attempts: [{ attempt: 1, raw: 'zz', parse: { ok: false, error: 'no_move', detail: '' }, latencyMs: 30 }, { attempt: 2, raw: 'zz', parse: { ok: false, error: 'no_move', detail: '' }, latencyMs: 30 }] } : undefined,
    metadata: { white: {}, black: {}, run: {} },
  });
  const ok = (ms: number) => ({ attempts: [{ attempt: 1, raw: 'e4', parse: { ok: true as const, san: 'e4', uci: 'e2e4', reason: '' }, latencyMs: ms }], latencyMs: ms });
  const retried = (ms: number) => ({ attempts: [{ attempt: 1, raw: '??', parse: { ok: false as const, error: 'illegal' as const, detail: '' }, latencyMs: ms }, { attempt: 2, raw: 'e4', parse: { ok: true as const, san: 'e4', uci: 'e2e4', reason: '' }, latencyMs: ms }], latencyMs: 2 * ms });
  it('counts illegal or unparseable replies per model turn, forfeits, and mean ms per move; bots have no rate', () => {
    const games = [
      g('model:a', 'ladder:L1', [ok(100), {}, retried(100), {}]),
      g('ladder:L1', 'model:a', [{}, ok(300)], 'b'),
    ];
    const st = playerStats(games);
    const a = st.find((x) => x.player === 'model:a')!;
    // turns: 3 moves + 1 forfeited turn; illegal replies: 1 (retried) + 2 (forfeit)
    expect(a.turns).toBe(4);
    expect(a.illegal).toBe(3);
    expect(a.illegalRate).toBeCloseTo(3 / 4, 9);
    expect(a.forfeits).toBe(1);
    expect(a.msPerMove).toBeCloseTo((100 + 200 + 300) / 3, 9);
    const l1 = st.find((x) => x.player === 'ladder:L1')!;
    expect(l1.illegal).toBe(0);
    expect(l1.msPerMove).toBeNull();
  });
});
