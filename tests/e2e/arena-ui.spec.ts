// A22 — arena UI in real Chromium with the real pinned model: start a small tournament from the
// browser, watch the standings update live, then the leaderboard with filters; export PGN, JSON
// and a plain-text summary whose contents match the stored result (read straight from IndexedDB,
// not through the app's own code). Also runs the CI puzzle subset from the browser.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { startServer, openApp, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';
import { fromPgn } from '../../src/game/pgn';

test.describe.configure({ mode: 'serial', timeout: 15 * 60_000 });
let site: Served;
test.beforeAll(async () => { site = await startServer(); });
test.afterAll(async () => { await site.close(); });

/** every stored result, read with the raw IndexedDB API */
const stored = (page: Page) => page.evaluate(() => new Promise<{ id: string; kind: string; fingerprint: string; games?: { white: string; black: string; result: string; moves: { san: string }[] }[]; standings?: { player: string; points: number }[]; report?: { byTheme: Record<string, { n: number; first: number; full: number }> } }[]>((resolve, reject) => {
  const open = indexedDB.open('pawnstorm-results');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains('results')) { resolve([]); return; }
    const req = db.transaction('results').objectStore('results').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  };
}));

async function download(page: Page, name: string): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).first().click()]);
  return readFileSync((await d.path())!, 'utf8');
}

test(`A22 arena: a small tournament from the browser with live standings, then the leaderboard with filters and matching exports`, async ({ browser }) => {
  const { page, errors } = await openApp(browser, `${site.url}#/arena`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // pick the players: two ladder bots and the default model
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L0', 'ladder:L1', `preset:${DEFAULT_MODEL}`]) await page.locator(`input[name=player][value="${p}"]`).check();
  await page.locator('#games-per-pair').fill('2');
  await page.locator('#max-plies').fill('30');
  await page.getByTestId('more-settings').locator('summary').click();
  await page.locator('#seed').fill('9');
  await page.getByRole('button', { name: 'Start tournament' }).click();
  // live: the progress and the standings change while games are being played
  const progress = page.getByTestId('progress');
  await expect(progress).toContainText(/of 6/);
  const standings = page.getByTestId('standings');
  await expect(standings.locator('tr[data-player]')).toHaveCount(3);
  await expect.poll(async () => Number(await standings.getAttribute('data-games')), { timeout: 10 * 60_000 }).toBeGreaterThanOrEqual(1);
  const midway = Number(await standings.getAttribute('data-games'));
  expect(midway).toBeLessThan(6);
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-state', 'done', { timeout: 10 * 60_000 });
  await expect(standings).toHaveAttribute('data-games', '6');
  const points = await standings.locator('tr[data-player]').evaluateAll((rows) => rows.map((r) => Number((r as HTMLElement).dataset.points)));
  expect(points.reduce((a, b) => a + b, 0)).toBe(6);
  // the ratings are hidden with so few games, and say why
  await expect(page.getByTestId('ratings')).toContainText(/needs 40 games/);

  // leaderboard: the stored result is listed; the filters hide and show it
  await page.goto(`${site.url}#/leaderboard`);
  const rows = page.locator('[data-testid=result]');
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId('leaderboard').locator('tr[data-player]')).toHaveCount(3);
  await page.locator('#filter-kind').selectOption('puzzles');
  await expect(rows).toHaveCount(0);
  await page.locator('#filter-kind').selectOption('tournament');
  await expect(rows).toHaveCount(1);
  await page.locator('#filter-mode').selectOption('free');
  await expect(rows).toHaveCount(0);
  await page.locator('#filter-mode').selectOption('all');
  await page.locator('#filter-player').selectOption(`preset:${DEFAULT_MODEL}`);
  await expect(rows).toHaveCount(1);
  await page.locator('#filter-player').selectOption('all');

  // exports match the stored result
  const [rec] = await stored(page);
  expect(rec.kind).toBe('tournament');
  const json = JSON.parse(await download(page, 'Export JSON'));
  expect(json).toEqual(rec);
  const pgn = await download(page, 'Export PGN');
  const games = pgn.trim().split(/\n\n(?=\[Event )/).map(fromPgn);
  expect(games).toHaveLength(rec.games!.length);
  games.forEach((g, i) => {
    expect(g.headers.White).toBe(rec.games![i].white);
    expect(g.result).toBe(rec.games![i].result);
    expect(g.sans).toEqual(rec.games![i].moves.map((m) => m.san));
    expect(g.headers.PawnstormFingerprint).toBe(rec.fingerprint);
  });
  const text = await download(page, 'Export text');
  expect(text).toContain(rec.fingerprint);
  for (const s of rec.standings!) expect(text).toMatch(new RegExp(`${s.player.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${s.points}\\b`));
  expect(errors).toEqual([]);
});

test(`A22 arena: the default model runs the CI puzzle subset from the browser; accuracy per theme is shown and stored`, async ({ browser }) => {
  const { page, errors } = await openApp(browser, `${site.url}#/arena`);
  await page.getByTestId('puzzles').locator('summary').click();
  await page.locator('#puzzle-player').selectOption(`preset:${DEFAULT_MODEL}`);
  await page.locator('#puzzle-set').selectOption('ci');
  await page.getByRole('button', { name: 'Run puzzles' }).click();
  const report = page.getByTestId('puzzle-report');
  await expect(report).toHaveAttribute('data-state', 'done', { timeout: 10 * 60_000 });
  const themes = report.locator('tr[data-theme]');
  expect(await themes.count()).toBeGreaterThanOrEqual(10);
  const all = await stored(page);
  const rec = all.find((r) => r.kind === 'puzzles')!;
  expect(rec).toBeTruthy();
  for (const [theme, a] of Object.entries(rec.report!.byTheme)) {
    const row = report.locator(`tr[data-theme="${theme}"]`);
    await expect(row).toHaveAttribute('data-first', String(a.first));
    await expect(row).toHaveAttribute('data-full', String(a.full));
    await expect(row).toHaveAttribute('data-n', String(a.n));
  }
  await page.goto(`${site.url}#/leaderboard`);
  await page.locator('#filter-kind').selectOption('puzzles');
  await expect(page.locator('[data-testid=result]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
