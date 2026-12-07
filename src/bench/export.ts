// Exports (UC08): every game as PGN with its D10 headers, the stored result as JSON, and a
// shareable plain-text summary written from the same stored result. Ratings are Bradley–Terry
// ratings relative to this app's ladder only.
import { toPgn } from '../game/pgn';
import type { TournamentResult } from './tournament';
import { MIN_GAMES } from './tournament';
import type { Accuracy, PuzzleResult } from './puzzles';
import type { GameRecord, MoveMode } from '../game/types';

/** A finished (or resigned) game from play, watch or guided mode, kept on this device (D8). */
export interface SavedGame {
  kind: 'game';
  id: string;
  created: string;
  view: 'play' | 'watch' | 'guided';
  settings: { mode: MoveMode | 'human'; white: string; black: string };
  game: GameRecord;
  fingerprint: string;
  complete: true;
}

export type BenchResult = TournamentResult | PuzzleResult | SavedGame;

export function exportPgn(r: BenchResult): string {
  if (r.kind === 'game') return toPgn({ ...r.game, metadata: { ...r.game.metadata, run: { ...r.game.metadata.run, fingerprint: r.fingerprint } } }).trim() + '\n';
  if (r.kind !== 'tournament') return '';
  return r.games.map((g) => toPgn({ ...g, metadata: { ...g.metadata, run: { ...g.metadata.run, fingerprint: r.fingerprint } } }).trim()).join('\n\n') + '\n';
}

export function exportJson(r: BenchResult): string { return JSON.stringify(r, null, 1) + '\n'; }

const pct = (x: number) => `${Math.round(x * 100)}%`;
const frac = (k: number, n: number) => `${k}/${n} (${pct(n ? k / n : 0)})`;
const pad = (s: string, n: number) => (s.length >= n ? s + ' ' : s + ' '.repeat(n - s.length));

export function summaryText(r: BenchResult): string {
  return r.kind === 'tournament' ? tournamentText(r) : r.kind === 'puzzles' ? puzzleText(r) : gameText(r);
}

function gameText(r: SavedGame): string {
  const g = r.game;
  return [
    `pawnstorm ${r.view} game, ${r.created}`,
    `White: ${r.settings.white}`,
    `Black: ${r.settings.black}`,
    `Result: ${g.result} (${g.termination}), ${g.moves.filter((m) => m.by !== 'opening').length} plies`,
    `Fingerprint: ${r.fingerprint}`,
    '',
  ].join('\n');
}

function seatLines(meta: Record<string, string | number | boolean | undefined>): string {
  const keys = ['model_id', 'sha256', 'quant', 'runtime', 'runtime_version', 'threads', 'temperature', 'top_p', 'seed', 'max_tokens', 'move_mode', 'prompt_profile', 'prompt_history'];
  return keys.filter((k) => meta[k] !== undefined).map((k) => `${k} ${meta[k]}`).join(', ');
}

function tournamentText(r: TournamentResult): string {
  const s = r.settings;
  const total = (s.players.length * (s.players.length - 1) / 2) * s.gamesPerPair;
  const w = Math.max(10, ...s.players.map((p) => p.length)) + 2;
  const out = [
    `pawnstorm tournament, ${r.created}`,
    `Players: ${s.players.join(', ')}`,
    `${r.games.length} games of ${total}${r.complete ? '' : ' (stopped early)'}: ${s.gamesPerPair} per pairing with colours swapped, openings from #${s.openingStart + 1} of the suite, max ${s.maxPlies} plies, move mode ${s.mode}, illegal-move policy ${s.policy}, seed ${s.seed}`,
    `Fingerprint: ${r.fingerprint}`,
    '',
    'Standings',
    `  ${pad('player', w)}${pad('points', 8)}${pad('won', 5)}${pad('drawn', 7)}${pad('lost', 6)}games`,
    ...r.standings.map((x) => `  ${pad(x.player, w)}${pad(String(x.points), 8)}${pad(String(x.wins), 5)}${pad(String(x.draws), 7)}${pad(String(x.losses), 6)}${x.games}`),
    '',
    `Ratings (Bradley–Terry, 95% interval; ladder-anchored: relative to ${r.ratings.find((x) => x.note === 'anchor')?.player ?? 'the first player'} = 0, on this app's ladder only)`,
    ...r.ratings.map((x) => `  ${pad(x.player, w)}${!x.shown ? `rating hidden: ${x.games} game${x.games === 1 ? '' : 's'} (needs ${MIN_GAMES})` : x.rating === null ? `no finite rating: ${x.note}` : `${Math.round(x.rating)} (${x.ci95 ? `${Math.round(x.ci95[0])} to ${Math.round(x.ci95[1])}` : 'interval unknown'})`}`),
    '',
    'Illegal or unparseable replies and speed',
    ...r.stats.map((x) => `  ${pad(x.player, w)}${x.illegal}/${x.turns} turns (${pct(x.illegalRate)}), ${x.forfeits} forfeit${x.forfeits === 1 ? '' : 's'}${x.msPerMove === null ? '' : `, ${Math.round(x.msPerMove)} ms per move`}`),
  ];
  const seats = new Map<string, string>();
  for (const g of r.games) for (const side of ['white', 'black'] as const) if (g[side].startsWith('model:')) seats.set(g[side], seatLines(g.metadata[side]));
  if (seats.size) out.push('', 'Models', ...[...seats].map(([id, line]) => `  ${id}: ${line}`));
  const run = r.games[0]?.metadata.run;
  if (run?.app_version || run?.device) out.push('', `App ${run.app_version ?? '?'}, device ${run.device ?? '?'}`);
  return out.join('\n') + '\n';
}

function puzzleText(r: PuzzleResult): string {
  const line = (name: string, a: Accuracy) => `  ${pad(name, 20)}${pad(frac(a.first, a.n), 16)}${frac(a.full, a.n)}`;
  return [
    `pawnstorm puzzles, ${r.created}`,
    `Player: ${r.settings.player} (${seatLines(r.player)})`,
    `${r.attempts.length} of ${r.settings.count} puzzles${r.complete ? '' : ' (stopped early)'} from the ${r.settings.set === 'ci' ? 'small CI' : 'full'} set (Lichess puzzle database, CC0), move mode ${r.settings.mode}, seed ${r.settings.seed}`,
    `Fingerprint: ${r.fingerprint}`,
    '',
    `  first move  ${frac(r.report.total.first, r.report.total.n)}`,
    `  full line   ${frac(r.report.total.full, r.report.total.n)}`,
    '',
    `  ${pad('theme', 20)}${pad('first move', 16)}full line`,
    ...Object.entries(r.report.byTheme).map(([t, a]) => line(t, a)),
  ].join('\n') + '\n';
}
