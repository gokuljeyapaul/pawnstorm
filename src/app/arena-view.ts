// The arena (#/arena) and leaderboard (#/leaderboard) screens (UC06–UC09): run a round-robin of
// bundled models, your own models and ladder bots, or a model through the puzzle set, all in this
// tab; watch the standings live; every result is stored on this device, listed with filters, and
// exported as PGN, JSON or a plain-text summary.
import copy from '../copy.json';
import { ENGINE_SEAT, REPEATABLE_ENGINE_SEATS } from '../players/gambit/pin';
import openingsJson from '../../fixtures/openings.json';
import puzzlesText from '../../fixtures/puzzles.jsonl?raw';
import { button, fill, h } from './dom';
import { arenaFixtures, loadSeat, seatLabel, type LoadedSeat } from './seats';
import { listUserModels, USER_PREFIX } from './user-models';
import { presetIds, DEFAULT_OPPONENT, isChessTrained } from '../players/preset';
import { runTournament, schedule, MIN_GAMES, tournamentRatings, type TournamentResult, type TournamentSettings } from '../bench/tournament';
import { parsePuzzles, runPuzzles, type PuzzleResult } from '../bench/puzzles';
import { exportJson, exportPgn, summaryText, type BenchResult } from '../bench/export';
import { deleteResult, listResults, saveResult } from '../bench/store';
import { scoreOf, type Rating } from '../bench/ratings';
import type { MoveMode } from '../game/types';

const A = copy.arena;
const B = copy.board;
const BT = copy.buttons;
const HOW = copy.how;
const openings = (openingsJson as { openings: { id: string; name: string; moves: string[] }[] }).openings;
const puzzles = parsePuzzles(puzzlesText);
const BOTS = ['ladder:L0', 'ladder:L1', 'ladder:L2', 'ladder:L3'];

/** the players, grouped as in the opponent list, weakest to strongest (A38); the engine's repeatable
 * levels only: max thinks on the clock and on several threads (A36) */
function playerGroups(): [string, string[]][] {
  return [
    [copy.game.group_bots, BOTS],
    [copy.game.group_models, [...presetIds().map((id) => `preset:${id}`), ...(__TEST_HOOKS__ ? arenaFixtures : [])]],
    [copy.game.group_yours, listUserModels().map((p) => `${USER_PREFIX}${p.id}`)],
    [copy.game.group_engine, REPEATABLE_ENGINE_SEATS],
  ];
}
const allPlayers = () => playerGroups().flatMap(([, specs]) => specs);
const label = (spec: string) => seatLabel(spec, '');
const who = (spec: string) => seatLabel(spec, copy.game.you);

function select(id: string, options: [string, string][], value?: string): HTMLSelectElement {
  const s = h('select', { id }) as HTMLSelectElement;
  for (const [v, t] of options) s.append(h('option', { value: v }, t));
  if (value !== undefined) s.value = value;
  return s;
}
const field = (id: string, text: string, control: HTMLElement) => h('div', { class: 'field' }, h('label', { for: id }, text), control);

/** cached loaded models for the page's lifetime of one run */
class Seats {
  private seats = new Map<string, LoadedSeat>();
  constructor(private readonly o: { policy: 'benchmark'; mode?: MoveMode }, private readonly onLoad: (name: string | null) => void) {}
  async make(spec: string, seed: number) {
    let s = this.seats.get(spec);
    if (!s) {
      this.onLoad(label(spec));
      try { s = await loadSeat(spec, () => {}, this.o); } finally { this.onLoad(null); }
      this.seats.set(spec, s);
    }
    return s.make(seed);
  }
}

function ratingLine(r: Rating, anchor: string): string {
  const player = label(r.player);
  if (!r.shown) return fill(A.rating_hidden, { player, n: r.games, min: MIN_GAMES });
  if (r.rating === null || !r.ci95) return fill(A.rating_unbounded, { player, why: r.why === 'won' ? A.why_won : r.why === 'lost' ? A.why_lost : fill(A.why_unlinked, { anchor }) });
  return fill(A.rating, { player, rating: Math.round(r.rating), low: Math.round(r.ci95[0]), high: Math.round(r.ci95[1]) });
}

/** "How ratings work": the method stays behind a disclosure (PERSONALITY §9) */
const ratingsHow = () => h('details', { class: 'how', 'data-how': '' }, h('summary', {}, HOW.ratings_title), h('p', {}, HOW.ratings));
const cell = (labelText: string, text: string) => h('td', { 'data-label': labelText }, text);

function standingsTable(r: TournamentResult): HTMLElement {
  const stats = new Map(r.stats.map((s) => [s.player, s]));
  const head = h('tr', {}, ...[A.player, A.points, A.won, A.drawn, A.lost, A.games, A.illegal, A.speed].map((t) => h('th', { scope: 'col' }, t)));
  const rows = r.standings.map((s) => {
    const st = stats.get(s.player);
    return h('tr', { 'data-player': s.player, 'data-points': String(s.points) },
      h('th', { scope: 'row' }, label(s.player)), cell(A.points, String(s.points)), cell(A.won, String(s.wins)), cell(A.drawn, String(s.draws)), cell(A.lost, String(s.losses)), cell(A.games, String(s.games)),
      cell(A.illegal, st && st.turns ? `${st.illegal}/${st.turns}` : '–'), cell(A.speed, st?.msPerMove != null ? `${Math.round(st.msPerMove)} ms` : '–'));
  });
  return h('table', { class: 'table', 'data-testid': 'standings', 'data-games': String(r.games.length) }, h('thead', {}, head), h('tbody', {}, ...rows));
}

function ratingsBlock(ratings: Rating[]): HTMLElement {
  const a = ratings.find((x) => x.note === 'anchor')?.player;
  const anchor = a ? label(a) : '–';
  return h('div', { 'data-testid': 'ratings' }, h('h3', {}, A.ratings), h('p', { class: 'muted' }, fill(A.ratings_note, { anchor })),
    h('ul', { class: 'ratings-list' }, ...ratings.map((r) => h('li', { 'data-player': r.player, 'data-shown': String(r.shown) }, ratingLine(r, anchor)))), ratingsHow());
}

function puzzleTable(r: PuzzleResult): HTMLElement {
  const pc = (k: number, n: number) => `${k}/${n} (${n ? Math.round((k / n) * 100) : 0}%)`;
  const row = (name: string, a: { n: number; first: number; full: number }, theme?: string) =>
    h('tr', theme ? { 'data-theme': theme, 'data-n': String(a.n), 'data-first': String(a.first), 'data-full': String(a.full) } : { 'data-total': '' },
      h('th', { scope: 'row' }, name), cell(A.first_move, pc(a.first, a.n)), cell(A.full_line, pc(a.full, a.n)));
  return h('table', { class: 'table', 'data-testid': 'puzzle-report', 'data-state': r.complete ? 'done' : 'running' },
    h('thead', {}, h('tr', {}, ...[A.theme, A.first_move, A.full_line].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, ...Object.entries(r.report.byTheme).map(([t, a]) => row(t, a, t)), row(A.total, r.report.total)));
}

export function arenaView(): { el: HTMLElement; dispose(): void } {
  const ac = new AbortController();
  const root = h('section', { class: 'arena' }, h('h1', {}, A.title));

  // --- tournament form
  const box = (spec: string) => {
    const input = h('input', { type: 'checkbox', name: 'player', value: spec, id: `p-${spec}` }) as HTMLInputElement;
    input.checked = spec === 'ladder:L0' || spec === 'ladder:L1' || spec === DEFAULT_OPPONENT;
    const experimental = spec.startsWith('preset:') && !isChessTrained(spec.slice('preset:'.length));
    return h('label', { class: 'chip', for: `p-${spec}`, ...(experimental ? { 'data-experimental': '' } : {}) }, input, h('span', { class: 'chip-text' }, label(spec)), experimental ? h('span', { class: 'badge experimental' }, copy.models.experimental) : '');
  };
  const groups = playerGroups().filter(([, specs]) => specs.length).map(([name, specs]) => {
    const boxesOf = specs.map(box);
    const isModels = name === copy.game.group_models;
    return { el: h('fieldset', isModels ? { 'aria-describedby': 'arena-model-note' } : {}, h('legend', {}, name),
      isModels ? h('p', { class: 'muted group-note', id: 'arena-model-note', 'data-testid': 'arena-model-note' }, A.model_note) : '',
      h('div', { class: 'chips' }, ...boxesOf)), boxes: boxesOf };
  });
  const boxes = groups.flatMap((g) => g.boxes);
  const summary = h('p', { class: 'muted selection', 'data-testid': 'arena-selection', 'aria-live': 'polite' }, '');
  // the players, open while you pick; a run folds them to one line naming who plays (open it to change)
  const pickedNames = h('p', { class: 'muted picked-names', 'data-testid': 'picked-names', hidden: '' }, '');
  const playersPanel = h('details', { class: 'players-panel', open: '', 'data-testid': 'players-panel' },
    h('summary', {}, h('span', { class: 'players-title' }, A.players)),
    h('fieldset', { class: 'players', 'aria-label': A.players }, ...groups.map((g) => g.el))) as HTMLDetailsElement;
  playersPanel.addEventListener('toggle', () => { pickedNames.hidden = playersPanel.open; });
  const picked = () => boxes.map((b) => b.querySelector('input') as HTMLInputElement).filter((i) => i.checked).map((i) => i.value);
  const gpp = h('input', { id: 'games-per-pair', type: 'number', min: '2', step: '2', value: '2', inputmode: 'numeric' }) as HTMLInputElement;
  const plies = h('input', { id: 'max-plies', type: 'number', min: '10', max: '200', value: '200', inputmode: 'numeric' }) as HTMLInputElement;
  const seed = h('input', { id: 'seed', type: 'number', min: '1', value: '1', inputmode: 'numeric' }) as HTMLInputElement;
  const mode = select('move-mode', [['listed', A.mode_listed], ['free', A.mode_free], ['constrained', A.mode_constrained]], 'listed');
  const status = h('p', { class: 'status', 'data-testid': 'arena-status', 'data-state': 'idle', 'aria-live': 'polite' }, '');
  const progress = h('p', { class: 'status', 'data-testid': 'progress', 'aria-live': 'polite' }, '');
  const loading = h('p', { class: 'muted', 'data-testid': 'loading', 'aria-live': 'polite' }, '');
  const live = h('div', { class: 'live' });
  const start = button(BT.start_tournament, () => void runT(), { class: 'button primary', type: 'button', 'data-testid': 'arena-start' });
  const stop = button(BT.stop, () => tAbort?.abort(), { class: 'button', type: 'button', hidden: '' });
  let tAbort: AbortController | null = null;
  // what Start would run: players picked and games in all, updated as the choices change
  const updateSummary = () => {
    const n = picked().length;
    const per = Math.max(2, Math.round(Number(gpp.value) / 2) * 2);
    summary.textContent = n < 2 ? A.selection_one : fill(A.selection, { players: n, games: (n * (n - 1)) / 2 * per });
    summary.dataset.players = String(n);
    pickedNames.textContent = picked().map(label).join(', ');
  };

  async function runT() {
    const players = picked();
    if (players.length < 2) { status.textContent = A.need_two; status.dataset.state = 'error'; return; }
    const s: TournamentSettings = { players, gamesPerPair: Math.max(2, Math.round(Number(gpp.value) / 2) * 2), openings, openingStart: 0, seed: Number(seed.value) || 1, maxPlies: Math.min(200, Math.max(10, Number(plies.value) || 200)), mode: mode.value as MoveMode, policy: 'benchmark' };
    const total = schedule(s).length;
    tAbort = new AbortController();
    const signal = AbortSignal.any ? AbortSignal.any([ac.signal, tAbort.signal]) : tAbort.signal;
    start.disabled = true; stop.hidden = false; status.dataset.state = 'running'; status.textContent = '';
    playersPanel.open = false;
    live.replaceChildren();
    progress.textContent = fill(A.progress, { n: 1, total, white: label(players[0]), black: label(players[1]), ply: 0 });
    const seats = new Seats({ policy: 'benchmark', mode: s.mode }, (name) => { loading.textContent = name ? fill(A.loading, { name }) : ''; });
    const pairs = schedule(s);
    const show = (r: TournamentResult) => live.replaceChildren(h('h2', {}, A.standings), standingsTable(r), ratingsBlock(r.ratings));
    show({ kind: 'tournament', id: '', created: '', settings: s, games: [], standings: players.map((p) => ({ player: p, games: 0, points: 0, wins: 0, draws: 0, losses: 0 })), ratings: [], stats: [], fingerprint: '', complete: false });
    let done = 0;
    try {
      const r = await runTournament(s, {
        makePlayer: (spec, sd) => seats.make(spec, sd), signal,
        run: { app_version: __APP_VERSION__, device: navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/)?.[0] ?? 'browser' },
        onMove: (g) => { const p = pairs[done]; if (p) progress.textContent = fill(A.progress, { n: done + 1, total, white: label(p.white), black: label(p.black), ply: g.moves.length }); },
        onGame: (partial) => { done = partial.games.length; show(partial); void saveResult(partial); },
      });
      show(r);
      await saveResult(r);
      progress.textContent = r.complete ? fill(A.progress_done, { total }) : fill(A.progress_stopped, { n: r.games.length, total });
      status.textContent = A.saved;
      status.dataset.state = r.complete ? 'done' : 'stopped';
    } catch (e) {
      status.textContent = A.error;
      status.dataset.state = 'error';
      console.warn('[pawnstorm]', e);
    } finally { start.disabled = false; stop.hidden = true; }
  }

  // --- puzzles
  const pPlayer = select('puzzle-player', allPlayers().map((p) => [p, label(p)]), DEFAULT_OPPONENT);
  const pSet = select('puzzle-set', [['ci', A.set_ci], ['all', fill(A.set_all, { n: puzzles.length })]], 'ci');
  const pProgress = h('p', { class: 'status', 'aria-live': 'polite' }, '');
  const pLive = h('div', {});
  const pRun = button(BT.run_puzzles, () => void runP(), { class: 'button', type: 'button' });
  async function runP() {
    const set = pSet.value as 'ci' | 'all';
    const list = puzzles.filter((p) => set === 'all' || p.ci);
    const spec = pPlayer.value;
    pRun.disabled = true; pLive.replaceChildren();
    const seats = new Seats({ policy: 'benchmark' }, (name) => { if (name) pProgress.textContent = fill(A.loading, { name }); });
    try {
      const r = await runPuzzles(set, list, spec, (sd) => seats.make(spec, sd), {
        seed: 1, mode: spec.startsWith('ladder:') || ENGINE_SEAT.test(spec) ? 'bot' : 'listed', signal: ac.signal,
        onPuzzle: (partial) => { pProgress.textContent = fill(A.puzzle_progress, { n: partial.attempts.length, total: list.length }); pLive.replaceChildren(puzzleTable(partial)); },
      });
      await saveResult(r);
      pLive.replaceChildren(puzzleTable(r));
      pProgress.textContent = A.saved;
    } catch (e) {
      pProgress.textContent = A.error;
      console.warn('[pawnstorm]', e);
    } finally { pRun.disabled = false; }
  }

  root.append(
    h('form', { class: 'card arena-form' },
      playersPanel, pickedNames,
      h('div', { class: 'field-row' }, field('games-per-pair', A.games_per_pair, gpp), field('max-plies', A.max_plies, plies)),
      h('details', { class: 'more-settings', 'data-testid': 'more-settings' }, h('summary', {}, A.more_settings), h('p', { class: 'muted' }, A.intro), field('seed', A.seed, seed), field('move-mode', A.mode, mode)),
      h('div', { class: 'actions' }, start, stop, summary)),
    h('div', { class: 'run-status' }, progress, status, loading), live,
    h('details', { class: 'panel section', 'data-testid': 'puzzles' }, h('summary', {}, A.puzzles), h('p', { class: 'muted' }, A.puzzles_intro),
      field('puzzle-player', A.puzzle_player, pPlayer), field('puzzle-set', A.puzzle_set, pSet), h('div', { class: 'actions' }, pRun), pProgress, pLive));
  const form = root.querySelector('form')!;
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', updateSummary);
  gpp.addEventListener('input', updateSummary);
  updateSummary();
  return { el: root, dispose: () => ac.abort() };
}

// ---------------------------------------------------------------- leaderboard

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name }) as HTMLAnchorElement;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const playersOf = (r: BenchResult) => (r.kind === 'tournament' ? r.settings.players : r.kind === 'puzzles' ? [r.settings.player] : [r.settings.white, r.settings.black].filter((x) => x !== 'human'));
const modeOf = (r: BenchResult) => r.settings.mode;
const modeLabel = (m: string) => (({ listed: A.mode_listed, free: A.mode_free, constrained: A.mode_constrained } as Record<string, string>)[m] ?? m);
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function leaderboardView(): { el: HTMLElement; dispose(): void } {
  const root = h('section', { class: 'leaderboard' }, h('h1', {}, B.title), h('p', { class: 'muted' }, B.intro));
  // Share results (the one primary action): the leaderboard as plain text, shared or copied
  const shareStatus = h('p', { class: 'status', 'data-testid': 'share-status', 'aria-live': 'polite' }, '');
  const share = button(BT.share, () => void doShare(), { class: 'button primary' });
  async function doShare() {
    const rs = shown();
    const text = [B.share_text, ...rs.map(summaryLine)].join('\n');
    try {
      if (navigator.share) await navigator.share({ title: B.share_text, text });
      else { await navigator.clipboard.writeText(text); shareStatus.textContent = B.shared; }
    } catch { shareStatus.textContent = B.share_failed; }
  }
  const kind = select('filter-kind', [['all', B.kind_all], ['tournament', B.kind_tournament], ['puzzles', B.kind_puzzles], ['game', B.kind_game]], 'all');
  const mode = select('filter-mode', [['all', B.mode_all], ['listed', A.mode_listed], ['free', A.mode_free], ['constrained', A.mode_constrained]], 'all');
  const player = select('filter-player', [['all', B.player_all]], 'all');
  const board = h('div', {});
  const list = h('ul', { class: 'result-list' });
  let all: BenchResult[] = [];
  const empty = h('div', { class: 'card empty-state', 'data-testid': 'board-empty' }, h('p', {}, B.empty));
  const resultsHow = h('details', { class: 'how', 'data-how': '' });
  const filled = h('div', {},
    h('div', { class: 'card filters' }, field('filter-kind', B.kind, kind), field('filter-mode', B.mode, mode), field('filter-player', B.player, player)),
    h('h2', {}, B.models), board, h('h2', {}, B.results), list, resultsHow);
  root.append(h('div', { class: 'actions' }, share), shareStatus, empty, filled);

  const shown = () => all.filter((r) => (kind.value === 'all' || r.kind === kind.value) && (mode.value === 'all' || modeOf(r) === mode.value) && (player.value === 'all' || playersOf(r).includes(player.value)));
  function render() {
    const rs = shown();
    empty.hidden = all.length > 0;
    filled.hidden = all.length === 0;
    root.dataset.state = all.length ? 'list' : 'empty';
    list.replaceChildren(...(rs.length ? rs.map(resultItem) : [h('li', { class: 'muted' }, B.empty)]));
    resultsHow.replaceChildren(h('summary', {}, HOW.title), ...rs.map((r) => { const device = r.kind === 'tournament' ? r.games[0]?.metadata.run.device : r.kind === 'puzzles' ? r.player.device : undefined; return h('p', { class: 'mono' }, [summaryLine(r), fill(HOW.fingerprint, { fp: r.fingerprint.slice(0, 16) }), device ? fill(HOW.device, { device: String(device) }) : ''].filter(Boolean).join(' · ')); }));
    share.disabled = all.length === 0;
    board.replaceChildren(leaderTable(rs), ratingsHow());
  }
  function summaryLine(r: BenchResult): string {
    const date = r.created.slice(0, 16).replace('T', ' ');
    return r.kind === 'tournament'
      ? fill(B.tournament_row, { date, players: r.settings.players.map(label).join(', '), games: r.games.length, mode: modeLabel(modeOf(r)) })
      : r.kind === 'puzzles' ? fill(B.puzzles_row, { date, player: label(r.settings.player), n: r.attempts.length, first: pct(r.report.total.firstRate), full: pct(r.report.total.fullRate) })
      : fill(B.game_row, { date, white: who(r.settings.white), black: who(r.settings.black), result: r.game.result });
  }
  function resultItem(r: BenchResult): HTMLElement {
    const text = summaryLine(r);
    const base = `pawnstorm-${r.kind}-${r.created.slice(0, 19).replace(/[:T]/g, '-')}`;
    return h('li', { class: 'card', 'data-testid': 'result', 'data-id': r.id, 'data-kind': r.kind },
      h('p', {}, text, r.complete ? '' : ` (${B.incomplete})`),
      h('div', { class: 'actions' },
        ...(r.kind !== 'puzzles' ? [button(BT.export_pgn, () => download(`${base}.pgn`, exportPgn(r), 'application/x-chess-pgn'), { class: 'button' })] : []),
        button(BT.export_json, () => download(`${base}.json`, exportJson(r), 'application/json'), { class: 'button' }),
        button(BT.export_text, () => download(`${base}.txt`, summaryText(r), 'text/plain'), { class: 'button' }),
        button(BT.delete, () => void deleteResult(r.id).then(load), { class: 'button danger' })));
  }
  /** players across the filtered results: tournament score, ratings fitted on all those games, illegal rate, speed, and puzzle accuracy */
  function leaderTable(rs: BenchResult[]): HTMLElement {
    const ts = rs.filter((r): r is TournamentResult => r.kind === 'tournament');
    const ps = rs.filter((r): r is PuzzleResult => r.kind === 'puzzles');
    const games = ts.flatMap((t) => t.games.map((g) => { const p = schedule(t.settings)[Number(g.metadata.run.game_index)]; return { white: p?.white ?? g.white, black: p?.black ?? g.black, score: scoreOf(g.result) ?? 0.5 }; }));
    const ratings = new Map(tournamentRatings(games).map((r) => [r.player, r]));
    const names = [...new Set([...ts.flatMap((t) => t.settings.players), ...ps.map((p) => p.settings.player)])];
    const rows = names.map((n) => {
      const st = ts.flatMap((t) => t.standings.filter((s) => s.player === n));
      const sx = ts.flatMap((t) => t.stats.filter((s) => s.player === n));
      const g = st.reduce((a, s) => a + s.games, 0), pts = st.reduce((a, s) => a + s.points, 0);
      const turns = sx.reduce((a, s) => a + s.turns, 0), ill = sx.reduce((a, s) => a + s.illegal, 0);
      const pz = ps.filter((p) => p.settings.player === n)[0];
      const r = ratings.get(n);
      return { n, g, pts, turns, ill, pz, r };
    }).sort((a, b) => (b.g ? b.pts / b.g : -1) - (a.g ? a.pts / a.g : -1));
    const head = h('tr', {}, ...[A.player, A.games, B.score, A.ratings, A.illegal, B.puzzles].map((t) => h('th', { scope: 'col' }, t)));
    return h('table', { class: 'table', 'data-testid': 'leaderboard' }, h('thead', {}, head), h('tbody', {}, ...rows.map((x) => h('tr', { 'data-player': x.n },
      h('th', { scope: 'row' }, label(x.n)), cell(A.games, String(x.g)), cell(B.score, x.g ? `${x.pts}/${x.g} (${pct(x.pts / x.g)})` : '–'),
      cell(A.ratings, !x.r ? '–' : !x.r.shown ? fill(B.rating_needs, { n: x.r.games, min: MIN_GAMES }) : x.r.rating === null || !x.r.ci95 ? (x.r.why === 'won' ? A.why_won : x.r.why === 'lost' ? A.why_lost : '–') : `${Math.round(x.r.rating)} (${Math.round(x.r.ci95[0])} to ${Math.round(x.r.ci95[1])})`),
      cell(A.illegal, x.turns ? `${x.ill}/${x.turns} (${pct(x.ill / x.turns)})` : '–'),
      cell(B.puzzles, x.pz ? `${pct(x.pz.report.total.firstRate)} / ${pct(x.pz.report.total.fullRate)}` : '–')))));
  }
  async function load() {
    all = await listResults();
    const names = [...new Set(all.flatMap(playersOf))].sort();
    const keep = player.value;
    player.replaceChildren(h('option', { value: 'all' }, B.player_all), ...names.map((n) => h('option', { value: n }, label(n))));
    player.value = names.includes(keep) ? keep : 'all';
    render();
  }
  for (const s of [kind, mode, player]) s.addEventListener('change', render);
  void load();
  return { el: root, dispose: () => {} };
}
