// S4 bench (building host, never CI): the arena's tournament and puzzle code with the real pinned
// models in headless Chromium, resumable in chunks (results are saved after every chunk).
//   npx tsx tools/bench_arena.ts --tournament [--chunk 4]
//   npx tsx tools/bench_arena.ts --puzzles [--only preset:x,ladder:L2] [--chunk 40]
//   npx tsx tools/bench_arena.ts --report
// Raw results: artifacts/bench/S4/. The report writes docs/evidence/S4/eval/{tournament.json,
// tournament.pgn,tournament.txt,puzzles.json} and docs/evidence/S4/arena_bench.md.
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openArena, serve } from './harness';
import { summarise, type TournamentResult, type TournamentSettings } from '../src/bench/tournament';
import { parsePuzzles, runPuzzles, type PuzzleResult } from '../src/bench/puzzles';
import { exportPgn, summaryText } from '../src/bench/export';
import { makeLadderPlayer } from '../src/players/ladder-player';
import type { LadderLevel } from '../src/players/ladder';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'artifacts/bench/S4');
const EV = path.join(ROOT, 'docs/evidence/S4');
const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const has = (n: string) => process.argv.includes(n);
const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
const read = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T;
const openings = read<{ openings: { id: string; name: string; moves: string[] }[] }>(path.join(ROOT, 'fixtures/openings.json')).openings;
const puzzlesText = readFileSync(path.join(ROOT, 'fixtures/puzzles.jsonl'), 'utf8');
const manifest = read<{ models: { id: string; params_b: number; size: number }[] }>(path.join(ROOT, 'scripts/model_manifest.json')).models;

/** the bench round-robin: three ladder bots, the default opponent and the two chat SLMs that came closest in S0b/S3 */
export const SETTINGS: TournamentSettings = {
  players: ['ladder:L0', 'ladder:L1', 'ladder:L2', 'preset:lfm2.5-230m-chess', 'preset:smollm2-360m', 'preset:qwen2.5-0.5b'],
  gamesPerPair: 8, openings, openingStart: 0, seed: 2026, maxPlies: 200, mode: 'listed', policy: 'benchmark',
};
const PUZZLE_PLAYERS = ['ladder:L1', 'ladder:L2', 'ladder:L3', ...manifest.map((m) => `preset:${m.id}`)];

async function page() {
  const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  const browser = await chromium.launch();
  const p = await openArena(browser, server.url, (l) => { if (/\[arena\] (tournament|puzzles|loaded)|pageerror/.test(l)) log(l); });
  if (!p) throw new Error('arena page did not start (npm run build:test)');
  const call = <T>(fn: string, a: unknown) => p.evaluate(([f, x]) => (window as unknown as { __pawnstorm: Record<string, (y: unknown) => Promise<unknown>> }).__pawnstorm[f](x), [fn, a] as const) as Promise<T>;
  return { call, close: async () => { await browser.close(); await server.close(); } };
}

async function tournament() {
  const file = path.join(OUT, 'tournament.json');
  let r: TournamentResult | null = existsSync(file) ? read<TournamentResult>(file) : null;
  const chunk = Number(arg('--chunk') ?? 4);
  const b = await page();
  try {
    while (!r?.complete) {
      r = await b.call<TournamentResult>('tournament', { ...SETTINGS, threads: Number(arg('--threads') ?? 4), resume: r ?? undefined, maxGames: chunk });
      writeFileSync(file, JSON.stringify(r));
      log(`tournament: ${r.games.length} games played; ${r.standings.map((s) => `${s.player} ${s.points}/${s.games}`).join(', ')}`);
    }
  } finally { await b.close(); }
}

async function puzzles() {
  const only = arg('--only')?.split(',');
  const chunk = Number(arg('--chunk') ?? 40);
  const list = parsePuzzles(puzzlesText);
  let b: Awaited<ReturnType<typeof page>> | null = null;
  try {
    for (const spec of PUZZLE_PLAYERS.filter((p) => !only || only.includes(p))) {
      const file = path.join(OUT, `puzzles-${spec.replace(':', '-')}.json`);
      let r: PuzzleResult | null = existsSync(file) ? read<PuzzleResult>(file) : null;
      while (!r?.complete) {
        if (spec.startsWith('ladder:')) {
          r = await runPuzzles('all', list, spec, async (sd) => makeLadderPlayer(spec.slice(7) as LadderLevel, sd), { seed: 1, mode: 'bot', resume: r ?? undefined });
        } else {
          b ??= await page();
          r = await b.call<PuzzleResult>('puzzles', { player: spec, set: 'all', jsonl: puzzlesText, threads: Number(arg('--threads') ?? 4), seed: 1, resume: r ?? undefined, max: chunk });
        }
        writeFileSync(file, JSON.stringify(r));
        log(`puzzles ${spec}: ${r.attempts.length}/${list.length}, first ${r.report.total.first}, full ${r.report.total.full}`);
      }
    }
  } finally { await b?.close(); }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [k === 0 ? 0 : Math.max(0, c - h), k === n ? 1 : Math.min(1, c + h)];
}

async function report() {
  mkdirSync(path.join(EV, 'eval'), { recursive: true });
  // standings, ratings and stats are recomputed from the games with the current code (the
  // fingerprint covers settings and games only, so it is unchanged)
  const raw = read<TournamentResult>(path.join(OUT, 'tournament.json'));
  const t = await summarise(raw, raw.games, raw.complete);
  if (t.fingerprint !== raw.fingerprint) throw new Error('fingerprint changed on recompute');
  writeFileSync(path.join(OUT, 'tournament.json'), JSON.stringify(t) + '\n');
  const lean = { ...t, settings: { ...t.settings, openings: t.settings.openings.map((o) => o.id) }, games: undefined, games_count: t.games.length, games_file: 'docs/evidence/S4/eval/tournament.pgn' };
  writeFileSync(path.join(EV, 'eval/tournament.json'), JSON.stringify(lean, null, 1) + '\n');
  writeFileSync(path.join(EV, 'eval/tournament.pgn'), exportPgn(t));
  writeFileSync(path.join(EV, 'eval/tournament.txt'), summaryText(t));
  const pz = PUZZLE_PLAYERS.map((s) => path.join(OUT, `puzzles-${s.replace(':', '-')}.json`)).filter(existsSync).map((f) => read<PuzzleResult>(f));
  const quality = existsSync(path.join(EV, 'eval/move_quality.json')) ? read<{ engine: { version: string; depth: number }; players: { player: string; moves: number; acpl: number; blunders: number; blunder_rate: number }[] }>(path.join(EV, 'eval/move_quality.json')) : null;
  const puzzlesOut = pz.map((r) => ({ player: r.settings.player, complete: r.complete, count: r.attempts.length, fingerprint: r.fingerprint, model: r.player, report: r.report, first_ci95: wilson(r.report.total.first, r.report.total.n), full_ci95: wilson(r.report.total.full, r.report.total.n), median_ms: [...r.attempts.map((a) => a.ms)].sort((a, b) => a - b)[Math.floor(r.attempts.length / 2)] ?? null, forfeits: r.attempts.filter((a) => a.forfeit).length, attempts: r.attempts.map(({ id, theme, answers, first, full, forfeit }) => ({ id, theme, answers, first, full, forfeit })) }));
  writeFileSync(path.join(EV, 'eval/puzzles.json'), JSON.stringify({ generated: new Date().toISOString(), set: 'all', source: 'fixtures/puzzles/source.json', results: puzzlesOut }, null, 1) + '\n');
  const themes = Object.keys(pz[0]?.report.byTheme ?? {});
  const md = [
    '# Arena bench (S4: A19, A21, A23)',
    '',
    `Generated by \`npx tsx tools/bench_arena.ts --report\` on ${new Date().toISOString().slice(0, 10)}. Building host, CPU only, real pinned models in headless Chromium through the same tournament and puzzle code as the Arena screen.`,
    '',
    '## Tournament',
    '',
    `Round-robin, ${t.settings.gamesPerPair} games per pairing with colours swapped over openings ${t.settings.openings[0].id}–${t.settings.openings[t.settings.gamesPerPair / 2 - 1].id}. Move mode ${t.settings.mode} for the chat models; LFM2.5-230M-Chess always picks among legal-move tokens (constrained). Illegal-move policy ${t.settings.policy}: a model that gives no legal move after its retries forfeits. Max ${t.settings.maxPlies} plies, seed ${t.settings.seed}. ${t.games.length} games${t.complete ? '' : ' (incomplete)'}.`,
    '',
    `Fingerprint \`${t.fingerprint}\`: re-running with the same model files, settings and seed reproduces it (A20).`,
    '',
    '| Player | Points | Won / drawn / lost | Rating (95% CI) | Illegal replies per turn | Forfeits | ms per move |',
    '|---|---|---|---|---|---|---|',
    ...t.standings.map((s) => {
      const r = t.ratings.find((x) => x.player === s.player)!;
      const st = t.stats.find((x) => x.player === s.player)!;
      const rating = !r.shown ? `hidden (${r.games} games)` : r.rating === null ? `none (${r.note})` : `${Math.round(r.rating)} (${Math.round(r.ci95![0])} to ${Math.round(r.ci95![1])})`;
      return `| ${s.player} | ${s.points}/${s.games} | ${s.wins} / ${s.draws} / ${s.losses} | ${rating} | ${st.illegal}/${st.turns} (${pct(st.illegalRate)}) | ${st.forfeits} | ${st.msPerMove === null ? '–' : Math.round(st.msPerMove)} |`;
    }),
    '',
    `Ratings are Bradley–Terry fits on these games only, anchored at ${t.ratings.find((x) => x.note === 'anchor')?.player ?? '?'} = 0 (D9): relative to this app's ladder, never chess-site ratings. A player, or a group of players, that won or lost every game against the rest has no finite rating relative to the anchor.`,
    '',
    '## Puzzles',
    '',
    `The full fixed set: ${pz[0]?.settings.count ?? 0} Lichess puzzles (CC0), 10 themes × 32, ratings 600–2200 (\`fixtures/puzzles/source.json\`). A move counts if it is the solution move or mates. Ladder bots are baselines.`,
    '',
    '| Player | First move (95% CI) | Full line (95% CI) | Forfeits | Median ms per puzzle |',
    '|---|---|---|---|---|',
    ...puzzlesOut.map((r) => `| ${r.player} | ${r.report.total.first}/${r.report.total.n} (${pct(r.report.total.firstRate)}; ${pct(r.first_ci95[0])}–${pct(r.first_ci95[1])}) | ${r.report.total.full}/${r.report.total.n} (${pct(r.report.total.fullRate)}; ${pct(r.full_ci95[0])}–${pct(r.full_ci95[1])}) | ${r.forfeits} | ${r.median_ms ?? '–'} |`),
    '',
    'First-move accuracy by theme:',
    '',
    `| Player | ${themes.join(' | ')} |`,
    `|---|${themes.map(() => '---').join('|')}|`,
    ...puzzlesOut.map((r) => `| ${r.player} | ${themes.map((th) => { const a = r.report.byTheme[th]; return a ? `${a.first}/${a.n}` : '–'; }).join(' | ')} |`),
    '',
    '## Move quality (A23, reference engine on the building host)',
    '',
    ...(quality ? [
      `Stockfish ${quality.engine.version} at depth ${quality.engine.depth} (GPL-3, host only, never bundled). Average centipawn loss per move, with evaluations clamped to ±1000; a blunder loses at least 300 centipawns. Opening-suite moves are not counted.`,
      '',
      '| Player | Moves | Average centipawn loss | Blunders |',
      '|---|---|---|---|',
      ...quality.players.map((q) => `| ${q.player} | ${q.moves} | ${q.acpl.toFixed(1)} | ${q.blunders} (${pct(q.blunder_rate)}) |`),
    ] : ['Not run yet.']),
    '',
    '## Limitations',
    '',
    '- One building host with a shared 4-thread cloud CPU; speeds are indicative only.',
    ...t.ratings.filter((r) => r.rating === null && /above/.test(r.note ?? '')).length ? [`- ${t.ratings.filter((r) => r.rating === null && /above/.test(r.note ?? '')).map((r) => r.player).join(' and ')} won every game against the rest, so this tournament cannot rate them on the ladder scale; the S1 ladder bench (docs/evidence/S1/model_selection.md) rates LFM2.5-230M-Chess at 601 (95% CI 426–776) relative to L0, level with L2.`] : [],
    `- ${t.settings.gamesPerPair} games per pairing. Each player has ${(t.settings.players.length - 1) * t.settings.gamesPerPair} games, the D9 minimum for a shown rating; the intervals are wide.`,
    '- The other chat SLMs (Qwen3-0.6B, Gemma 3 1B, Llama 3.2 1B) are in the puzzle bench but not the tournament, to keep it within a day on this CPU; S0b measured them against the ladder.',
    '- Puzzle positions come from real games, so chat models see many pieces; they are given the legal moves (listed mode), as in play.',
    '',
  ].join('\n');
  writeFileSync(path.join(EV, 'arena_bench.md'), md);
  log('report written');
}

if (has('--tournament')) await tournament();
else if (has('--puzzles')) await puzzles();
else if (has('--report')) await report();
else console.log('usage: npx tsx tools/bench_arena.ts --tournament | --puzzles [--only a,b] | --report');
