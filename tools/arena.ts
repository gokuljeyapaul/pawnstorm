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

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = <T>(rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T;
const manifest = read<{ models: { id: string; file: string; size: number }[] }>('scripts/model_manifest.json').models;
const openings = read<{ openings: { id: string; name: string; moves: string[] }[] }>('fixtures/openings.json').openings;
const limits = loadLimits(read('config/limits.json'));

const USAGE = `pawnstorm arena — play games headlessly (real models in headless Chromium)

Usage: npm run arena -- --white <seat> --black <seat> [options]

Seats:
  preset:<id>      a pinned preset model (${manifest.map((m) => m.id).join(', ')})
  ladder:L0..L3    built-in ladder bots: ladder:L0 random, L1 greedy, L2 minimax d2, L3 alpha-beta d3

Options:
  --games <n>          games to play, colours swap every game (default 2)
  --max-plies <n>      ply cap, then a draw by adjudication (default ${limits.maxPlies})
  --mode <m>           move mode: free | listed | constrained (default listed)
  --policy <p>         illegal-move policy: benchmark (forfeit) | casual (flagged random move) (default benchmark)
  --seed <n>           base seed (default 1)
  --opening-start <n>  first opening of fixtures/openings.json to use (default 0); --no-openings to start from the initial position
  --threads <n>        inference threads (default: all cores when cross-origin isolated)
  --temperature <t>    override the profile temperature (default: profile, 0)
  --json <file>        write the game records (with every model attempt) as JSON
  --quiet              print only results, not per-move progress
  --help               show this help

Models are read from .cache/models/ (run bash scripts/setup.sh first); nothing is downloaded here.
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

function checkSeat(s: string | undefined, label: string): string {
  if (!s) fail(`${label} seat is required (see --help)`);
  if (/^ladder:L[0-3]$/.test(s)) return s;
  const m = /^preset:(.+)$/.exec(s);
  if (m && manifest.some((x) => x.id === m[1])) return s;
  fail(`unknown seat "${s}" for ${label}: use preset:<id> (${manifest.map((x) => x.id).join(', ')}) or ladder:L0..L3`);
}

async function main() {
  if (has('--help') || has('-h')) { process.stdout.write(USAGE); return; }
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
  if (white.startsWith('ladder:') && black.startsWith('ladder:')) {
    records = [];
    for (let g = 0; g < games; g++) {
      const opening = ops.length ? ops[(openingStart + Math.floor(g / 2)) % ops.length] : undefined;
      const swap = g % 2 === 1;
      const gameSeed = seed * 1000 + g;
      const w = makeLadderPlayer((swap ? black : white).slice(7) as LadderLevel, gameSeed);
      const b = makeLadderPlayer((swap ? white : black).slice(7) as LadderLevel, gameSeed + 500);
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

main().catch((e) => { console.error(e); process.exit(1); });
