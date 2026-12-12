// A35 — pick the players (owner request, 2026-12-12): the play and coach screens let you choose the
// opponent, your colour and (coach screen) the coach; the watch screen lets you choose White and Black.
// Every list holds the built-in engine, every bundled model, your own models and the ladder bots, and a
// change starts a new game with the chosen players. The engine has no separate home card any more.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, tapMove, plies } from './ui';
import type { Served } from '../../tools/harness';
import { readFileSync } from 'node:fs';

const PRESETS = (JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string }[] }).models.map((m) => `preset:${m.id}`);
const EVERY = ['engine:gambit', ...PRESETS, 'ladder:L0', 'ladder:L1', 'ladder:L2', 'ladder:L3'];

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 3 * 60_000 });

async function values(page: Page, id: string): Promise<string[]> {
  await expect(page.locator(`select#${id}`)).toBeVisible();
  return page.locator(`select#${id} option`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
}
const hashParam = (page: Page, k: string) => page.evaluate((key) => new URLSearchParams(location.hash.split('?')[1] ?? '').get(key), k);

test('A35 pick: the engine is one of the players, with no separate home card', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/`);
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByTestId('engine')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Play the engine' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('A35 pick: the play screen lists every player and switches to the one you choose', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=ladder:L0`);
  const opp = page.getByLabel('Opponent');
  await expect(opp).toHaveValue('ladder:L0');
  const listed = await values(page, 'pick-opponent');
  for (const v of EVERY) expect(listed).toContain(v);
  await opp.selectOption('engine:gambit');
  await expect.poll(() => hashParam(page, 'opponent')).toBe('engine:gambit');
  await expect(page.locator('h1')).toHaveText('You vs gambit engine (strong)');
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 60_000 });
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
  expect(errors).toEqual([]);
});

test('A35 pick: you can take Black, and the engine moves first', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=engine:gambit`);
  await page.getByLabel('You play').selectOption('b');
  await expect.poll(() => hashParam(page, 'human')).toBe('b');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(1);
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 60_000 });
  await expect(page.locator('[data-square]').first()).toHaveAttribute('data-square', 'h1'); // the board turns round for Black
  expect(errors).toEqual([]);
});

test('A35 pick: the watch screen lets you choose White and Black, the engine included', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/watch?white=ladder:L0&black=ladder:L0`);
  for (const id of ['pick-white', 'pick-black']) { const listed = await values(page, id); for (const v of EVERY) expect(listed).toContain(v); }
  await page.getByLabel('White', { exact: true }).selectOption('engine:gambit');
  await expect.poll(() => hashParam(page, 'white')).toBe('engine:gambit');
  await page.getByLabel('Black', { exact: true }).selectOption('ladder:L1');
  await expect.poll(() => hashParam(page, 'black')).toBe('ladder:L1');
  await expect(page.locator('h1')).toHaveText('gambit engine (strong) vs Beginner bot');
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('A35 pick: the coach screen lets you choose the opponent and the coach', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/coach?opponent=ladder:L0&coach=rules`);
  const listed = await values(page, 'pick-opponent');
  for (const v of EVERY) expect(listed).toContain(v);
  const coaches = await values(page, 'pick-coach');
  expect(coaches).toContain('rules');
  for (const v of PRESETS) expect(coaches).toContain(v);
  await page.getByLabel('Opponent').selectOption('engine:gambit');
  await expect.poll(() => hashParam(page, 'opponent')).toBe('engine:gambit');
  await expect.poll(() => hashParam(page, 'coach')).toBe('rules');
  expect(errors).toEqual([]);
});
