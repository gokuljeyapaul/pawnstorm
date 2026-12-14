// Headless arena CLI (dev/bench/CI only, not part of the product): the same app code in headless
// Chromium via Playwright for model seats; ladder-only games run directly in Node.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { playGame } from '../src/game/controller';
import { toPgn } from '../src/game/pgn';
import type { GameRecord, IllegalPolicy, MoveMode } from '../src/game/types';
import { makeLadderPlayer } from '../src/players/ladder-player';
import type { LadderLevel } from '../src/players/ladder';
import { loadLimits } from '../src/config/limits';
import { illegalStats } from './bench_stats';
import { runTournament, type TournamentResult, type TournamentSettings } from '../src/bench/tournament';
import { parsePuzzles, runPuzzles, type PuzzleResult } from '../src/bench/puzzles';
import { summaryText } from '../src/bench/export';
import { ENGINE_SEAT, EngineFileError, checkNetwork, engineBudget } from '../src/players/gambit/pin';
import { nodeSpawner } from '../src/players/gambit/fast-threads';
import { availableParallelism } from 'node:os';
import { EngineCore, makeEnginePlayer, type AskMove } from '../src/players/gambit/engine';
import type { Player } from '../src/players/types';
import { Board } from '../src/game/rules';
import copyJson from '../src/copy.json';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = <T>(rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T;
const manifest = read<{ models: { id: string; file: string; size: number }[] }>('scripts/model_manifest.json').models;
type Opening = { id: string; name: string; moves: string[] };
const limits = loadLimits(read('config/limits.json'));

const USAGE = `pawnstorm arena — play games headlessly (real models in headless Chromium)

Usage: npm run arena -- --white <seat> --black <seat> [options]
       npm run arena -- --tournament --players <seat,seat,...> [--games-per-pair <even n>] [options]
       npm run arena -- --puzzles --player <seat> [--set ci|all] [options]

Seats:
  preset:<id>      a pinned preset model (${manifest.map((m) => m.id).join(', ')})
  ladder:L0..L3    built-in ladder bots: ladder:L0 random, L1 greedy, L2 minimax d2, L3 alpha-beta d3
  engine:gambit[:<level>|:<nodes>]  the built-in gambit engine (runs in Node): levels easy (1000
                   positions per move), medium (20000), strong (300000, the default) and max (about
                   2 s per move on up to 4 threads; not exactly repeatable), or a number of positions

Options:
  --games <n>          games to play, colours swap every game (default 2)
  --max-plies <n>      ply cap, then a draw by adjudication (default ${limits.maxPlies})
  --mode <m>           move mode: free | listed | constrained (default listed)
  --policy <p>         illegal-move policy: benchmark (forfeit) | casual (flagged random move) (default benchmark)
  --seed <n>           base seed (default 1)
  --opening-start <n>  first opening of the suite to use (default 0); --no-openings to start from the initial position
  --openings-file <f>  another opening suite, as JSON { "openings": [{ "id", "name", "moves": [SAN...] }] }
                       (default fixtures/openings.json); every line is checked against the rules first
  --threads <n>        inference threads (default: all cores when cross-origin isolated)
  --temperature <t>    override the profile temperature (default: profile, 0)
  --json <file>        write the game records (with every model attempt) as JSON
                       (--tournament / --puzzles: the whole result, as the app stores it)

Tournament and puzzles (D10): a round-robin with colours swapped over the opening suite, or the
fixed Lichess puzzle subset; prints the same plain-text summary the app exports. The illegal-move
policy is benchmark (forfeit) unless --policy says otherwise.
  --quiet              print only results, not per-move progress
  --help               show this help

Models are read from .cache/models/ (run bash scripts/setup.sh first); nothing is downloaded here.
The engine's network is read from src/players/gambit/ (PAWNSTORM_ENGINE_NET overrides it, for tests)
and checked against its pinned sha256 before any game.
`;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(name);
function fail(msg: string, code = 2): never {
  console.error(`arena: ${msg}`);
  process.exit(code);
}

/** the opening suite: fixtures/openings.json, or --openings-file; a file that is not a list of legal lines is refused */
function loadOpenings(): Opening[] {
  const file = arg('--openings-file');
  if (!file) return read<{ openings: Opening[] }>('fixtures/openings.json').openings;
  let list: unknown;
  try { list = (JSON.parse(readFileSync(file, 'utf8')) as { openings?: unknown }).openings; } catch (e) { fail(`--openings-file ${file}: not readable JSON (${(e as Error).message})`); }
  if (!Array.isArray(list) || list.length === 0) fail(`--openings-file ${file}: no "openings" list`);
  return list.map((o: Partial<Opening>, i: number) => {
    if (typeof o?.id !== 'string' || !Array.isArray(o.moves)) fail(`--openings-file ${file}: opening ${i + 1} needs an "id" and a "moves" list`);
    const b = new Board();
    for (const m of o.moves) if (typeof m !== 'string' || !b.play(m)) fail(`--openings-file ${file}: opening ${o.id} has an illegal move "${m}"`);
    return { id: o.id, name: typeof o.name === 'string' ? o.name : o.id, moves: o.moves as string[] };
  });
}
const openings = loadOpenings();

function checkSeat(s: string | undefined, label: string): string {
  if (!s) fail(`${label} seat is required (see --help)`);
  if (/^ladder:L[0-3]$/.test(s) || ENGINE_SEAT.test(s)) return s;
  const m = /^preset:(.+)$/.exec(s);
  if (m && manifest.some((x) => x.id === m[1])) return s;
  fail(`unknown seat "${s}" for ${label}: use preset:<id> (${manifest.map((x) => x.id).join(', ')}) or ladder:L0..L3 or engine:gambit`);
}

// built-in bots run in Node: the ladder, and the gambit engine (the same core the app runs in a worker)
const isBot = (s: string) => s.startsWith('ladder:') || ENGINE_SEAT.test(s);
let engine: Promise<AskMove> | null = null;
async function startEngine(): Promise<AskMove> {
  const file = process.env.PAWNSTORM_ENGINE_NET ?? path.join(ROOT, 'src/players/gambit/gambit-g15-xxl.bin');
  const b = readFileSync(file);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  try { await checkNetwork(buf, copyJson.game.engine_damaged); } catch (e) { if (e instanceof EngineFileError) fail(e.message, 5); throw e; }
  // max's helper threads: worker_threads running gambit's helper through tsx
  const core = await EngineCore.create(buf, await nodeSpawner(path.join(ROOT, 'src/players/gambit/fast-worker.ts')));
  return async (game, ctx, budget) => core.move(game, ctx.fen, ctx.uciHistory, budget);
}
async function makeBot(spec: string, seed: number): Promise<Player> {
  if (ENGINE_SEAT.test(spec)) return makeEnginePlayer(await (engine ??= startEngine()), engineBudget(spec, availableParallelism(), true));
  return makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
}

async function main() {
  if (has('--help') || has('-h')) { process.stdout.write(USAGE); return; }
  if (has('--tournament') || has('--puzzles')) return bench();
  const white = checkSeat(arg('--white'), 'white');
  const black = checkSeat(arg('--black'), 'black');
  const games = Number(arg('--games') ?? 2);
  const maxPlies = Number(arg('--max-plies') ?? limits.maxPlies);
  const mode = (arg('--mode') ?? 'listed') as MoveMode;
  const policy = (arg('--policy') ?? 'benchmark') as IllegalPolicy;
  const seed = Number(arg('--seed') ?? 1);
  const threads = arg('--threads') ? Number(arg('--threads')) : undefined;
  const temperature = arg('--temperature') !== undefined ? Number(arg('--temperature')) : undefined;
  const openingStart = Number(arg('--opening-start') ?? 0);
  const useOpenings = !has('--no-openings');
  if (!['free', 'listed', 'constrained'].includes(mode)) fail(`unknown move mode ${mode}`);
  if (!['benchmark', 'casual'].includes(policy)) fail(`unknown policy ${policy}`);
  if (!(games >= 1) || !(maxPlies >= 1)) fail('--games and --max-plies must be positive');
  const quiet = has('--quiet');
  const ops = useOpenings ? openings : [];

  let records: GameRecord[];
  if (isBot(white) && isBot(black)) {
    records = [];
    for (let g = 0; g < games; g++) {
      const opening = ops.length ? ops[(openingStart + Math.floor(g / 2)) % ops.length] : undefined;
      const swap = g % 2 === 1;
      const gameSeed = seed * 1000 + g;
      const w = await makeBot(swap ? black : white, gameSeed);
      const b = await makeBot(swap ? white : black, gameSeed + 500);
      records.push(await playGame({ white: w, black: b, opening, maxPlies, run: { game_index: g, seed: gameSeed } }));
    }
  } else {
    for (const s of [white, black]) {
      if (!s.startsWith('preset:')) continue;
      const m = manifest.find((x) => x.id === s.slice(7))!;
      if (!existsSync(path.join(ROOT, '.cache/models', m.file))) fail(`model ${m.id} is not cached in .cache/models/ — run: bash scripts/setup.sh`, 3);
    }
    if (!existsSync(path.join(ROOT, 'dist-test/arena.html'))) {
      console.error('arena: building the test bundle (dist-test/)…');
      execFileSync('npx', ['vite', 'build', '--mode', 'test', '--outDir', 'dist-test', '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit' });
    }
    const { chromium } = await import('playwright');
    const { serve, openArena, playGames } = await import('./harness');
    const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
    const browser = await chromium.launch();
    try {
      const page = await openArena(browser, server.url, (l) => { if (!quiet || !l.includes(' ply ')) console.error(l); });
      if (!page) fail('the arena page did not start (is dist-test/ a test build?)', 4);
      records = await playGames<GameRecord[]>(page, { white, black, games, maxPlies, mode, policy, seed, openings: ops, openingStart, threads, temperature });
    } finally {
      await browser.close();
      await server.close();
    }
  }

  const jsonOut = arg('--json');
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(records, null, 1));
  let totalIllegal = 0;
  records.forEach((r, i) => {
    console.log(`\n=== Game ${i + 1}/${records.length}: ${r.white} vs ${r.black}${r.opening ? ` — ${r.opening}` : ''}`);
    console.log(toPgn(r));
    const parts: string[] = [];
    for (const side of ['white', 'black'] as const) {
      const id = side === 'white' ? r.white : r.black;
      if (!id.startsWith('model:')) continue;
      const s = illegalStats(r, side);
      totalIllegal += s.illegal;
      parts.push(`${id}: ${s.illegal} illegal/unparseable replies over ${s.turns} turns (first-try failures ${s.firstAttemptFailures}, flagged moves ${s.flagged}${s.forfeit ? ', forfeited' : ''})`);
    }
    console.log(`Result: ${r.result} (${r.termination}, ${r.moves.length} plies)`);
    console.log(`Illegal moves: ${parts.reduce((n, p) => n + Number(p.split(': ')[1].split(' ')[0]), 0)}${parts.length ? ' — ' + parts.join('; ') : ''}`);
  });
  console.log(`\nTotal illegal moves: ${totalIllegal}`);
}

async function bench() {
  const seats = has('--tournament') ? (arg('--players') ?? '').split(',').filter(Boolean) : [arg('--player') ?? ''];
  seats.forEach((x, i) => checkSeat(x, `player ${i + 1}`));
  const mode = (arg('--mode') ?? 'listed') as MoveMode;
  const policy = (arg('--policy') ?? 'benchmark') as IllegalPolicy;
  const seed = Number(arg('--seed') ?? 1);
  const threads = arg('--threads') ? Number(arg('--threads')) : undefined;
  const quiet = has('--quiet');
  let result: TournamentResult | PuzzleResult;
  if (has('--tournament')) {
    const s: TournamentSettings = { players: seats, gamesPerPair: Number(arg('--games-per-pair') ?? 2), openings, openingStart: Number(arg('--opening-start') ?? 0), seed, maxPlies: Number(arg('--max-plies') ?? limits.maxPlies), mode, policy };
    if (seats.length < 2) fail('--tournament needs at least two --players');
    if (s.gamesPerPair % 2) fail('--games-per-pair must be even (colours are swapped)');
    if (seats.every(isBot)) {
      result = await runTournament(s, { makePlayer: makeBot, onGame: (r) => { if (!quiet) console.error(`game ${r.games.length}: ${r.games.at(-1)!.white} vs ${r.games.at(-1)!.black} ${r.games.at(-1)!.result}`); } });
    } else result = await inBrowser<TournamentResult>('tournament', { ...s, threads }, quiet);
  } else {
    const set = (arg('--set') ?? 'ci') as 'ci' | 'all';
    const text = readFileSync(path.join(ROOT, 'fixtures/puzzles.jsonl'), 'utf8');
    if (isBot(seats[0])) {
      const list = parsePuzzles(text).filter((p) => set === 'all' || p.ci);
      result = await runPuzzles(set, list, seats[0], (sd) => makeBot(seats[0], sd), { seed, mode: 'bot' });
    } else result = await inBrowser<PuzzleResult>('puzzles', { player: seats[0], set, jsonl: text, threads, seed, mode: has('--mode') ? mode : undefined }, quiet);
  }
  const out = arg('--json');
  if (out) writeFileSync(out, JSON.stringify(result, null, 1));
  process.stdout.write(summaryText(result));
}

async function inBrowser<T>(fn: string, a: unknown, quiet: boolean): Promise<T> {
  for (const m of manifest) if (JSON.stringify(a).includes(`preset:${m.id}`) && !existsSync(path.join(ROOT, '.cache/models', m.file))) fail(`model ${m.id} is not cached in .cache/models/ — run: bash scripts/setup.sh`, 3);
  if (!existsSync(path.join(ROOT, 'dist-test/arena.html'))) execFileSync('npx', ['vite', 'build', '--mode', 'test', '--outDir', 'dist-test', '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit' });
  const { chromium } = await import('playwright');
  const { serve, openArena } = await import('./harness');
  const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  const browser = await chromium.launch();
  try {
    const page = await openArena(browser, server.url, (l) => { if (!quiet || !l.includes(' ply ')) console.error(l); });
    if (!page) fail('the arena page did not start (is dist-test/ a test build?)', 4);
    return await page.evaluate(([f, x]) => (window as unknown as { __pawnstorm: Record<string, (y: unknown) => Promise<unknown>> }).__pawnstorm[f](x), [fn, a] as const) as T;
  } finally { await browser.close(); await server.close(); }
}

main().catch((e) => { console.error(e); process.exit(1); });
