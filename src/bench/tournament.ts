// Tournaments (D10, UC06): a round-robin where every pairing plays its games with colours swapped
// over the opening suite, with deterministic seeds; standings, Bradley–Terry ratings (D9) and
// per-player illegal-move rates and speed. Runs anywhere: in the page (arena screen) or headless.
import { playGame } from '../game/controller';
import type { GameRecord, IllegalPolicy, MoveMode } from '../game/types';
import type { Player } from '../players/types';
import { resultFingerprint } from './fingerprint';
import { fitRatings, scoreOf, type Rating } from './ratings';

export interface Opening { id: string; name: string; moves: string[] }
export interface TournamentSettings {
  players: string[];
  /** even: each pairing plays half its games with each colour */
  gamesPerPair: number;
  openings: Opening[];
  openingStart: number;
  seed: number;
  maxPlies: number;
  mode: MoveMode;
  policy: IllegalPolicy;
}
export interface Pairing { index: number; white: string; black: string; opening: Opening | null; seed: number }
export interface Standing { player: string; games: number; points: number; wins: number; draws: number; losses: number }
export interface PlayerStats { player: string; turns: number; illegal: number; illegalRate: number; forfeits: number; msPerMove: number | null }
export interface TournamentResult {
  kind: 'tournament';
  id: string;
  created: string;
  settings: TournamentSettings;
  games: GameRecord[];
  standings: Standing[];
  ratings: Rating[];
  stats: PlayerStats[];
  fingerprint: string;
  complete: boolean;
}
type Scored = { white: string; black: string; score: number };

/** D9 thresholds: a rating is shown only with this many games against this many opponents */
export const MIN_GAMES = 40;
export const MIN_OPPONENTS = 2;

export function schedule(s: TournamentSettings): Pairing[] {
  if (s.players.length < 2) throw new Error('a tournament needs at least two players');
  if (new Set(s.players).size !== s.players.length) throw new Error('a player is listed twice');
  if (!(s.gamesPerPair >= 2) || s.gamesPerPair % 2) throw new Error('games per pairing must be even, so colours can be swapped');
  const out: Pairing[] = [];
  for (let i = 0; i < s.players.length; i++) {
    for (let j = i + 1; j < s.players.length; j++) {
      for (let k = 0; k < s.gamesPerPair; k++) {
        const [white, black] = k % 2 === 0 ? [s.players[i], s.players[j]] : [s.players[j], s.players[i]];
        const opening = s.openings.length ? s.openings[(s.openingStart + Math.floor(k / 2)) % s.openings.length] : null;
        const index = out.length;
        out.push({ index, white, black, opening, seed: s.seed * 1_000_000 + index * 1000 });
      }
    }
  }
  return out;
}

export function standings(games: Scored[]): Standing[] {
  const m = new Map<string, Standing>();
  const row = (p: string) => m.get(p) ?? m.set(p, { player: p, games: 0, points: 0, wins: 0, draws: 0, losses: 0 }).get(p)!;
  for (const g of games) {
    for (const [p, pts] of [[g.white, g.score], [g.black, 1 - g.score]] as const) {
      const r = row(p);
      r.games++; r.points += pts;
      if (pts === 1) r.wins++; else if (pts === 0.5) r.draws++; else r.losses++;
    }
  }
  return [...m.values()].sort((a, b) => b.points - a.points || (a.player < b.player ? -1 : 1));
}

export function tournamentRatings(games: Scored[]): Rating[] {
  return fitRatings(games, { anchor: 'ladder:L0', minGames: MIN_GAMES, minOpponents: MIN_OPPONENTS });
}

/** illegal or unparseable replies per model turn (including a forfeited turn), forfeits, and mean ms per move */
export function playerStats(games: GameRecord[], name: (g: GameRecord, side: 'white' | 'black') => string = (g, side) => g[side]): PlayerStats[] {
  const m = new Map<string, { turns: number; illegal: number; forfeits: number; ms: number[]; model: boolean }>();
  for (const g of games) {
    for (const side of ['white', 'black'] as const) {
      const id = name(g, side);
      const r = m.get(id) ?? m.set(id, { turns: 0, illegal: 0, forfeits: 0, ms: [], model: false }).get(id)!;
      const model = g[side].startsWith('model:');
      r.model ||= model;
      for (const mv of g.moves.filter((x) => x.by === side)) {
        r.turns++;
        r.illegal += (mv.attempts ?? []).filter((a) => !a.parse.ok).length;
        if (model && mv.latencyMs !== undefined) r.ms.push(mv.latencyMs);
      }
      if (g.forfeit && g.forfeit.by === side[0]) { r.turns++; r.forfeits++; r.illegal += g.forfeit.attempts.filter((a) => !a.parse.ok).length; }
    }
  }
  return [...m.entries()].map(([player, r]) => ({
    player, turns: r.turns, illegal: r.illegal, illegalRate: r.turns ? r.illegal / r.turns : 0, forfeits: r.forfeits,
    msPerMove: r.model && r.ms.length ? r.ms.reduce((a, b) => a + b, 0) / r.ms.length : null,
  })).sort((a, b) => (a.player < b.player ? -1 : 1));
}

export interface RunOptions {
  makePlayer(spec: string, seed: number): Promise<Player>;
  onGame?(partial: TournamentResult): void;
  onMove?(game: GameRecord): void;
  signal?: AbortSignal;
  run?: Record<string, string | number | boolean>;
  /** continue a stopped tournament: its games so far (in schedule order) and its id and start time */
  resume?: { id: string; created: string; games: GameRecord[] };
  /** stop after this many new games (the result is incomplete until every game is played) */
  maxGames?: number;
}

/** standings, ratings and stats by seat spec (preset:…, user:…, ladder:…), from the games played so far */
/** every entrant is listed from the start, at zero until they have played */
function withEveryone(rows: Standing[], players: string[]): Standing[] {
  const missing = players.filter((p) => !rows.some((r) => r.player === p)).sort();
  return [...rows, ...missing.map((player) => ({ player, games: 0, points: 0, wins: 0, draws: 0, losses: 0 }))];
}

export async function summarise(base: Pick<TournamentResult, 'id' | 'created' | 'settings'>, games: GameRecord[], complete: boolean): Promise<TournamentResult> {
  const pairs = schedule(base.settings);
  const spec = (g: GameRecord, side: 'white' | 'black') => { const p = pairs[Number(g.metadata.run.game_index)]; return p ? p[side] : g[side]; };
  const scored = games.map((g) => ({ white: spec(g, 'white'), black: spec(g, 'black'), score: scoreOf(g.result) ?? 0.5 }));
  return {
    kind: 'tournament', ...base, games,
    standings: withEveryone(standings(scored), base.settings.players), ratings: tournamentRatings(scored), stats: playerStats(games, spec),
    fingerprint: await resultFingerprint(base.settings, games), complete,
  };
}

export async function runTournament(s: TournamentSettings, o: RunOptions): Promise<TournamentResult> {
  const pairs = schedule(s);
  const created = o.resume?.created ?? new Date().toISOString();
  const base = { id: o.resume?.id ?? `tournament-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, created, settings: s };
  const games: GameRecord[] = [...(o.resume?.games ?? [])];
  games.forEach((g, i) => { if (Number(g.metadata.run.game_index) !== i) throw new Error(`resumed game ${i} is game ${g.metadata.run.game_index} of the schedule`); });
  let fresh = 0;
  for (const p of pairs.slice(games.length)) {
    if (o.signal?.aborted || (o.maxGames !== undefined && fresh >= o.maxGames)) break;
    fresh++;
    const white = await o.makePlayer(p.white, p.seed);
    const black = await o.makePlayer(p.black, p.seed + 500);
    const rec = await playGame({
      white, black, opening: p.opening ?? undefined, maxPlies: s.maxPlies, signal: o.signal, onMove: o.onMove,
      run: { event: 'pawnstorm tournament', ...o.run, round: p.index + 1, game_index: p.index, seed: p.seed, tournament_seed: s.seed, games_per_pair: s.gamesPerPair, move_mode: s.mode, illegal_policy: s.policy },
    });
    if (rec.result === '*') break; // stopped mid-game: the unfinished game is not kept
    games.push(rec);
    o.onGame?.(await summarise(base, games.slice(), false));
  }
  return summarise(base, games, games.length === pairs.length);
}
