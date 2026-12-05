// A29 — browser only: the production `dist/`, served by a plain static file server with no backend
// and no special headers, passes watch, play, guided and a small tournament with a real preset
// model, and every request the page (or its service worker) makes goes to the static server or the
// model's download host (Hugging Face), asserted from the network log.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, routeModels, tapMove, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 15 * 60_000 });

const P = `preset:${DEFAULT_MODEL}`;
const humanTurn = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 240_000 });

test('A29 the production build on a plain static server: watch, play, guided and a tournament; every request goes to the site or Hugging Face', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await routeModels(ctx);
  const origins = new Set<string>();
  ctx.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:')) origins.add(new URL(r.url()).origin); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });

  await page.goto(`${server.url}#/watch?white=${P}&black=${P}&speed=fast`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Pause match' }).click();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  await page.goto(`${server.url}#/play?opponent=${P}`);
  await humanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);

  await page.goto(`${server.url}#/coach?opponent=${P}&coach=rules`);
  await humanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await humanTurn(page);
  await page.getByRole('button', { name: 'Get a hint' }).click();
  await expect(page.getByTestId('hint')).toHaveAttribute('data-level', '1', { timeout: 60_000 });

  await page.goto(`${server.url}#/arena`);
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L1', P]) await page.locator(`input[name=player][value="${p}"]`).check();
  await page.locator('#max-plies').fill('20');
  await page.getByRole('button', { name: 'Start tournament' }).click();
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-state', 'done', { timeout: 600_000 });

  expect([...origins].sort()).toEqual([new URL(server.url).origin, 'https://huggingface.co'].sort());
  expect(violations, 'CSP violations').toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});
