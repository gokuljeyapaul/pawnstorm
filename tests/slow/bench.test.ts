// A20 + A21 with the real pinned model (real runtime, real Chromium): the shipped default plays a
// 4-game benchmark twice with the same file, settings and seed at temperature 0 and gives identical
// PGNs, results and fingerprint; it runs the CI puzzle subset and writes a results file with
// per-theme accuracy. Uses the test build's arena page (dist-test, built by build:test).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openArena, serve, type Served } from '../../tools/harness';
import { ROOT, loadJson, openings } from '../unit/fixtures';
import type { TournamentResult } from '../../src/bench/tournament';
import type { PuzzleResult } from '../../src/bench/puzzles';
import { toPgn } from '../../src/game/pgn';

const manifest = loadJson<{ models: { id: string; sha256: string }[] }>('scripts/model_manifest.json').models;
const smokeId = spawnSync('python3', ['scripts/smoke_model.py'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const model = manifest.find((m) => m.id === smokeId)!;
const puzzlesText = readFileSync(path.join(ROOT, 'fixtures/puzzles.jsonl'), 'utf8');

let browser: Browser; let server: Served; let page: Page | null;
beforeAll(async () => {
  server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  browser = await chromium.launch();
  page = await openArena(browser, server.url);
});
afterAll(async () => { await browser?.close(); await server?.close(); });

const call = <T>(fn: string, arg: unknown) => page!.evaluate(([f, a]) => (window as unknown as { __pawnstorm: Record<string, (x: unknown) => Promise<unknown>> }).__pawnstorm[f](a), [fn, arg] as const) as Promise<T>;

describe(`A20 reproducibility with the real model (preset:${smokeId})`, () => {
  it('a 4-game benchmark run twice gives identical PGNs, results and fingerprint; another seed differs', async () => {
    expect(page).not.toBeNull();
    const s = { players: [`preset:${smokeId}`, 'ladder:L1'], gamesPerPair: 4, openings, openingStart: 0, seed: 5, maxPlies: 40, mode: 'constrained', policy: 'benchmark', threads: 1, date: '2026.12.05' };
    const a = await call<TournamentResult>('tournament', s);
    const b = await call<TournamentResult>('tournament', s);
    expect(a.complete).toBe(true);
    expect(a.games).toHaveLength(4);
    for (const g of a.games) {
      const seat = g.white.startsWith('model:') ? g.metadata.white : g.metadata.black;
      expect(seat.sha256).toBe(model.sha256);
      expect(seat.temperature).toBe(0);
    }
    expect(b.games.map(toPgn)).toEqual(a.games.map(toPgn));
    expect(b.fingerprint).toBe(a.fingerprint);
    const c = await call<TournamentResult>('tournament', { ...s, seed: 6 });
    expect(c.fingerprint).not.toBe(a.fingerprint);
  }, 30 * 60_000);
});

describe(`A21 the real model on the CI puzzle subset (preset:${smokeId})`, () => {
  it('writes a results file with first-move and full-line accuracy per theme', async () => {
    const r = await call<PuzzleResult>('puzzles', { player: `preset:${smokeId}`, set: 'ci', jsonl: puzzlesText, threads: 1 });
    expect(r.complete).toBe(true);
    expect(r.attempts.length).toBe(r.settings.count);
    expect(r.player.sha256).toBe(model.sha256);
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'puzzles-')), 'puzzles-ci.json');
    writeFileSync(out, JSON.stringify(r, null, 1));
    const back = JSON.parse(readFileSync(out, 'utf8')) as PuzzleResult;
    const themes = Object.keys(back.report.byTheme);
    expect(themes.length).toBeGreaterThanOrEqual(10);
    let n = 0;
    for (const t of themes) {
      const a = back.report.byTheme[t];
      expect(a.n).toBeGreaterThan(0);
      expect(a.first).toBeLessThanOrEqual(a.n);
      expect(a.full).toBeLessThanOrEqual(a.first);
      n += a.n;
    }
    expect(n).toBe(back.attempts.length);
    console.log(`[A21] ${smokeId} CI puzzles: first ${back.report.total.first}/${back.report.total.n}, full ${back.report.total.full}/${back.report.total.n}`);
  }, 30 * 60_000);
});
