// A25 — your data: removing one model, game or benchmark run removes only that; "Clear all data"
// empties every store (Cache Storage, the origin private file system, IndexedDB, local storage),
// except downloaded model files when you keep them, and the next load behaves like a fresh install.
// Production build (`dist/`), plain static server with no special headers.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { startServer, routeModels, tapMove, plies, DEFAULT_MODEL, openAddModel, openDetails } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 15 * 60_000 });

const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; file: string }[] };
const SMOL_PATH = path.join('.cache/models', manifest.models.find((m) => m.id === 'smollm2-360m')!.file);
const P = `preset:${DEFAULT_MODEL}`;
const humanTurn = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 240_000 });

/** What this site has stored, read from inside the page. */
async function stores(page: Page) {
  return page.evaluate(async () => {
    const dbs = (await indexedDB.databases()).map((d) => d.name);
    let results = 0;
    if (dbs.includes('pawnstorm-results')) {
      results = await new Promise<number>((resolve) => {
        const open = indexedDB.open('pawnstorm-results');
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('results')) { db.close(); return resolve(0); }
          const req = db.transaction('results').objectStore('results').count();
          req.onsuccess = () => { db.close(); resolve(req.result); };
        };
        open.onerror = () => resolve(-1);
      });
    }
    const caches_ = await caches.keys();
    const entries: Record<string, number> = {};
    for (const k of caches_) entries[k] = (await (await caches.open(k)).keys()).length;
    const opfs: string[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
        else opfs.push(`${prefix}${name}`);
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return { dbs, results, caches: entries, opfs, local: localStorage.length };
  });
}
const modelFiles = (s: Awaited<ReturnType<typeof stores>>) => Object.entries(s.caches).filter(([k]) => /model/i.test(k)).reduce((a, [, n]) => a + n, 0);

async function playAndResign(page: Page) {
  await page.goto(`${server.url}#/`); // via home: opening the same game link again would not start a new game
  await page.goto(`${server.url}#/play?opponent=${P}`);
  await humanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);
  await humanTurn(page);
  await page.getByRole('button', { name: 'Resign' }).click();
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'over');
}
async function smallTournament(page: Page, seed: string) {
  await page.goto(`${server.url}#/arena`);
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L0', 'ladder:L1']) await page.locator(`input[name=player][value="${p}"]`).check();
  await page.locator('#max-plies').fill('20');
  await openDetails(page, 'more-settings');
  await page.locator('#seed').fill(seed);
  await page.getByRole('button', { name: 'Start tournament' }).click();
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-state', 'done', { timeout: 120_000 });
}
async function clearAll(page: Page, keepModels: boolean) {
  await page.goto(server.url);
  await page.getByRole('button', { name: 'Settings' }).click();
  const keep = page.getByLabel('Keep downloaded models');
  if (keepModels) await keep.check(); else await keep.uncheck();
  let message = '';
  page.once('dialog', (d) => { message = d.message(); void d.accept(); });
  await page.getByRole('button', { name: 'Clear all data' }).click();
  await expect(page.getByTestId('cleared')).toBeVisible({ timeout: 30_000 });
  return message;
}

test('A25 removing one game, one benchmark run or one model removes only that one', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await routeModels(ctx);
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());

  await playAndResign(page);
  await playAndResign(page);
  await smallTournament(page, '1');
  await smallTournament(page, '2');
  await page.goto(`${server.url}#/models`);
  await openAddModel(page);
  await page.getByLabel('Model file on this device').setInputFiles(SMOL_PATH);
  await expect(page.getByTestId('review')).toBeVisible({ timeout: 180_000 });
  await page.getByLabel('Name').fill('Mine from disk');
  await page.getByRole('button', { name: 'Save model' }).click();
  await expect(page.getByTestId('model-list').locator('li', { hasText: 'Mine from disk' })).toBeVisible();

  const before = await stores(page);
  expect(before.results).toBe(4); // two saved games, two tournaments
  expect(before.opfs.length).toBe(1);
  expect(modelFiles(before)).toBe(1);

  // one game
  await page.goto(`${server.url}#/leaderboard`);
  await page.locator('#filter-kind').selectOption('game');
  await expect(page.getByTestId('result')).toHaveCount(2);
  await page.getByTestId('result').first().getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('result')).toHaveCount(1);
  // one tournament
  await page.locator('#filter-kind').selectOption('tournament');
  await expect(page.getByTestId('result')).toHaveCount(2);
  await page.getByTestId('result').first().getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('result')).toHaveCount(1);
  expect((await stores(page)).results).toBe(2);

  // your own model: its file goes, the downloaded preset stays
  await page.goto(`${server.url}#/models`);
  await openAddModel(page);
  await page.getByTestId('model-list').locator('li', { hasText: 'Mine from disk' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('model-list').locator('li', { hasText: 'Mine from disk' })).toHaveCount(0);
  let s = await stores(page);
  expect(s.opfs).toEqual([]);
  expect(modelFiles(s)).toBe(1);
  expect(s.results).toBe(2);

  // a downloaded preset: only its file goes
  const preset = page.getByTestId('model-list').locator(`li[data-model-id="${DEFAULT_MODEL}"]`);
  await preset.getByRole('button', { name: 'Delete download' }).click();
  await expect(preset.getByRole('button', { name: 'Delete download' })).toHaveCount(0);
  s = await stores(page);
  expect(modelFiles(s)).toBe(0);
  expect(s.results).toBe(2);
  await ctx.close();
});

test('A25 "Clear all data" keeps downloaded models when asked, empties everything otherwise, and the next load is a fresh install', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const downloads = new Map<string, number>();
  await routeModels(ctx, downloads);
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());

  await playAndResign(page);
  await smallTournament(page, '3');
  await page.goto(`${server.url}#/models`);
  await openAddModel(page);
  await page.getByLabel('Model file on this device').setInputFiles(SMOL_PATH);
  await expect(page.getByTestId('review')).toBeVisible({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Save model' }).click();
  expect(downloads.get(DEFAULT_MODEL)).toBe(1);

  // keep the downloaded models
  page.removeAllListeners('dialog');
  const msg = await clearAll(page, true);
  expect(msg).toMatch(/saved games/i);
  expect(msg).toMatch(/results/i);
  expect(msg).toMatch(/your own models/i);
  expect(msg).not.toMatch(/downloaded models/i);
  let s = await stores(page);
  expect(s.results).toBe(0);
  expect(s.local).toBe(0);
  expect(s.opfs).toEqual([]);
  expect(modelFiles(s)).toBe(1);
  await page.reload();
  await page.goto(`${server.url}#/leaderboard`);
  await expect(page.getByTestId('result')).toHaveCount(0);
  await playAndResign(page);
  expect(downloads.get(DEFAULT_MODEL), 'the kept model is not downloaded again').toBe(1);

  // everything
  const all = await clearAll(page, false);
  expect(all).toMatch(/downloaded models/i);
  s = await stores(page);
  expect(s.results).toBe(0);
  expect(s.local).toBe(0);
  expect(s.opfs).toEqual([]);
  expect(Object.values(s.caches).reduce((a, n) => a + n, 0)).toBe(0);

  // the next load behaves like a fresh install: no results, no own models, the model downloads again
  await page.reload();
  await page.goto(`${server.url}#/models`);
  await expect(page.getByTestId('empty')).toBeVisible();
  await playAndResign(page);
  expect(downloads.get(DEFAULT_MODEL)).toBe(2);
  await ctx.close();
});
