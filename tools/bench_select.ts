// S0 selection bench (A05), building host only (D1 "bench"): every candidate within D1 plays the
// ladder under D10 rules (opening suite, colours swapped, deterministic seeds, 200-ply cap,
// listed move mode, benchmark illegal-move policy), in real headless Chromium through the same
// app code. Resumable: each pair of games is appended to artifacts/bench/S0/<id>.json.
//
//   npx tsx tools/bench_select.ts [--games-l0 40] [--games-l1 10] [--only id,id] [--threads 4]
//   npx tsx tools/bench_select.ts --report      # writes docs/evidence/S0/eval/* and model_selection.md
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { serve, openArena, playGames, loadPreset, unloadPreset, type LoadedInfo } from './harness';
import { playGame } from '../src/game/controller';
import { makeLadderPlayer } from '../src/players/ladder-player';
import type { LadderLevel } from '../src/players/ladder';
import type { GameRecord } from '../src/game/types';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg0 = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const OUT = path.join(ROOT, arg0('--out') ?? 'artifacts/bench/S0');
const read = <T>(rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T;
const manifest = read<{ models: { id: string; name: string; file: string; params_b: number; size: number }[] }>('scripts/model_manifest.json').models;
const openings = read<{ openings: { id: string; name: string; moves: string[] }[] }>('fixtures/openings.json').openings;
const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const gamesL0 = Number(arg('--games-l0') ?? 40);
const gamesL1 = Number(arg('--games-l1') ?? 10);
const threads = Number(arg('--threads') ?? 4);
const only = arg('--only')?.split(',');
// optional extra opponents to anchor strong candidates' ratings, e.g. --extra L2,L3 --games-extra 10
const extra = (arg('--extra')?.split(',') ?? []) as string[];
const gamesExtra = Number(arg('--games-extra') ?? 10);
mkdirSync(OUT, { recursive: true });

const log = (s: string) => { const line = `${new Date().toISOString()} ${s}`; console.log(line); writeFileSync(path.join(OUT, 'bench.log'), line + '\n', { flag: 'a' }); };

/** RSS of this bench's own browser: Chromium processes descending from this Node process only. */
function chromiumRssMb(): number {
  const parent = new Map<number, number>();
  const pids = readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map(Number);
  for (const pid of pids) {
    try { parent.set(pid, Number(readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /, '').split(' ')[1])); } catch { /* gone */ }
  }
  const mine = (pid: number) => { for (let p = pid, n = 0; p > 1 && n < 64; p = parent.get(p) ?? 0, n++) if (p === process.pid) return true; return false; };
  let kb = 0;
  for (const pid of pids) {
    if (!mine(pid)) continue;
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      if (!/chrom/i.test(cmd)) continue;
      const m = readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/);
      if (m) kb += Number(m[1]);
    } catch { /* process gone */ }
  }
  return Math.round(kb / 1024);
}

interface Store { id: string; load?: LoadedInfo & { load_ms: number }; peak_rss_mb: number; batches: Record<string, GameRecord[]>; }

async function ladderAnchors() {
  const file = path.join(OUT, 'ladder.json');
  if (existsSync(file)) return;
  const pairs: [LadderLevel, LadderLevel][] = [['L0', 'L1'], ['L0', 'L2'], ['L1', 'L2'], ['L1', 'L3'], ['L2', 'L3'], ['L0', 'L3']];
  const recs: GameRecord[] = [];
  for (const [a, b] of pairs) {
    for (let g = 0; g < 40; g++) {
      const swap = g % 2 === 1;
      const op = openings[Math.floor(g / 2) % openings.length];
      const w = makeLadderPlayer(swap ? b : a, 7000 + g), k = makeLadderPlayer(swap ? a : b, 8000 + g);
      recs.push(await playGame({ white: w, black: k, opening: op, maxPlies: 200 }));
    }
    log(`ladder anchor ${a}-${b}: 40 games`);
  }
  writeFileSync(file, JSON.stringify(recs));
}

async function runCandidate(page: import('playwright').Page, id: string) {
  const file = path.join(OUT, `${id}.json`);
  const store: Store = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { id, peak_rss_mb: 0, batches: {} };
  const plan: { opp: string; start: number; n: number }[] = [];
  for (let i = 0; i < gamesL0 / 2; i++) plan.push({ opp: 'ladder:L0', start: i, n: 2 });
  for (let i = 0; i < gamesL1 / 2; i++) plan.push({ opp: 'ladder:L1', start: 25 + i, n: 2 });
  extra.forEach((lvl, k) => { for (let i = 0; i < gamesExtra / 2; i++) plan.push({ opp: `ladder:${lvl}`, start: 30 + 5 * k + i, n: 2 }); });
  const rssOnly = process.argv.includes('--remeasure-rss');
  const todo = rssOnly ? [{ opp: 'ladder:L1', start: 25, n: 2 }] : plan.filter((p) => !store.batches[`${p.opp}#${p.start}`]);
  if (!todo.length) { log(`${id}: complete`); return; }
  if (rssOnly) store.peak_rss_mb = 0;
  const t0 = Date.now();
  const info = await loadPreset(page, id, { threads });
  store.load = { ...info, load_ms: Date.now() - t0 };
  log(`${id}: loaded (${info.threads} threads, multithread=${info.multithread}, isolated=${info.crossOriginIsolated}) in ${store.load.load_ms} ms; ${todo.length} batches to play`);
  const sampler = setInterval(() => { store.peak_rss_mb = Math.max(store.peak_rss_mb, chromiumRssMb()); }, 2000);
  try {
    for (const b of todo) {
      const tb = Date.now();
      const recs = await playGames<GameRecord[]>(page, { white: `preset:${id}`, black: b.opp, games: b.n, maxPlies: 200, mode: 'listed', policy: 'benchmark', seed: (b.opp === 'ladder:L0' ? 1 : b.opp === 'ladder:L1' ? 101 : 201) + b.start, openings, openingStart: b.start, threads });
      if (!rssOnly) store.batches[`${b.opp}#${b.start}`] = recs;
      writeFileSync(file, JSON.stringify(store));
      log(`${id} vs ${b.opp} opening ${openings[b.start].id}: ${recs.map((r) => `${r.white.replace('model:', '')}-${r.black.replace('model:', '')} ${r.result} ${r.termination} ${r.moves.length}p`).join(' | ')} (${Math.round((Date.now() - tb) / 1000)} s)`);
    }
  } finally {
    clearInterval(sampler);
    writeFileSync(file, JSON.stringify(store));
    await unloadPreset(page, id);
  }
}

async function main() {
  if (process.argv.includes('--report')) { (await import('./bench_report')).report(); return; }
  log(`bench start: candidates ${(only ?? manifest.map((m) => m.id)).join(', ')}; ${gamesL0} games vs L0 + ${gamesL1} vs L1 each; threads ${threads}`);
  await ladderAnchors();
  const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  const browser = await chromium.launch();
  try {
    for (const m of manifest) {
      if (only && !only.includes(m.id)) continue;
      const page = await openArena(browser, server.url, (l) => { if (!l.includes(' ply ')) log(`  [page] ${l}`); });
      if (!page) throw new Error('arena page did not start');
      await runCandidate(page, m.id);
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  log('bench done');
}

main().catch((e) => { log(`bench FAILED: ${e?.stack ?? e}`); process.exit(1); });
