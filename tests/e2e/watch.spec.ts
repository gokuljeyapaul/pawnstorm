// A09 — watch mode: two real SLMs play (one model against itself is loaded once), with pause, step
// and speed; each move shows the model's reason in its own words; a flagged fallback move is marked.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, plies, DEFAULT_MODEL, openDetails } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 10 * 60_000 });

test('A09 watch: one model against itself is downloaded once; pause, step and speed control the game', async () => {
  const { page, counter } = await openApp(browser, `${server.url}#/watch?white=preset:${DEFAULT_MODEL}&black=preset:${DEFAULT_MODEL}&speed=fast`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBeGreaterThanOrEqual(4);
  expect(counter.get(DEFAULT_MODEL)).toBe(1);
  await page.getByRole('button', { name: 'Pause match' }).click();
  const paused = await plies(page);
  await page.waitForTimeout(3000);
  expect(await plies(page)).toBeLessThanOrEqual(paused + 1); // a move already in flight may land
  const stable = await plies(page);
  await page.getByRole('button', { name: 'Step once' }).click();
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(stable + 1);
  await page.waitForTimeout(1500);
  expect(await plies(page)).toBe(stable + 1);
  await page.getByLabel('Speed').selectOption('slow');
  await expect(page.getByLabel('Speed')).toHaveValue('slow');
  // every model move shows a reason in the model's own words
  const reasons = page.locator('[data-testid=move-list] [data-reason]');
  expect(await reasons.count()).toBeGreaterThanOrEqual(stable);
  expect((await reasons.first().getAttribute('data-reason'))!.length).toBeGreaterThan(0);
});

test('A09 watch: a chat model explains its moves, and a fallback move after illegal replies is visibly flagged', async () => {
  // SmolLM2-360M replies with illegal or garbled moves often (S0 bench), so a flagged fallback appears quickly
  const { page } = await openApp(browser, `${server.url}#/watch?white=preset:smollm2-360m&black=preset:${DEFAULT_MODEL}&speed=fast`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await openDetails(page, 'moves'); // the move list is an accordion, closed by default
  await expect(page.locator('[data-testid=move-list] [data-flagged="true"]').first()).toBeVisible({ timeout: 8 * 60_000 });
  await expect(page.locator('[data-testid=move-list] [data-flagged="true"]').first()).toContainText(/moved for the model/i);
  const chatReasons = page.locator('[data-testid=move-list] [data-side="w"][data-reason]:not([data-flagged="true"])');
  if (await chatReasons.count()) expect((await chatReasons.first().getAttribute('data-reason'))!.length).toBeGreaterThan(3);
});
