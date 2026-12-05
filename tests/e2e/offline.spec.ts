// A24 — offline: after the app and a model have been loaded once, with the network blocked, play,
// watch, guided and arena modes all work from this browser's own copies, and nothing reaches the
// network. Production build (`dist/`), plain static server with no special headers.
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, routeModels, tapMove, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 15 * 60_000 });

const P = `preset:${DEFAULT_MODEL}`;
const humanTurn = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 240_000 });

/** Block the network: anything that would leave the browser is recorded and refused. */
async function goOffline(ctx: BrowserContext) {
  const hits: string[] = [];
  await ctx.route('**/*', (route) => { hits.push(route.request().url()); return route.abort('internetdisconnected'); });
  await ctx.setOffline(true);
  return hits;
}

test('A24 offline: after one visit, play, watch, guided and arena work with the network blocked, and no request leaves the browser', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await routeModels(ctx);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // one online visit: the app shell and the default model are loaded once
  await page.goto(`${server.url}#/play?opponent=${P}`);
  await humanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);
  await page.goto(`${server.url}#/arena`);
  await expect(page.getByRole('button', { name: 'Start tournament' })).toBeVisible();

  const hits = await goOffline(ctx);

  // a fresh load of the app with the network off: it says so, and every mode still works
  await page.goto(server.url);
  await expect(page.getByTestId('offline')).toContainText("You're offline", { timeout: 30_000 });

  await page.goto(`${server.url}#/play?opponent=${P}`);
  await humanTurn(page);
  await tapMove(page, 'd2', 'd4');
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);

  await page.goto(`${server.url}#/watch?white=${P}&black=${P}&speed=fast`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Pause match' }).click();

  await page.goto(`${server.url}#/coach?opponent=${P}&coach=rules`);
  await humanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await humanTurn(page);
  await page.getByRole('button', { name: 'Get a hint' }).click();
  await expect(page.getByTestId('hint')).toHaveAttribute('data-level', '1', { timeout: 60_000 });

  await page.goto(`${server.url}#/arena`);
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L0', 'ladder:L1', P]) await page.locator(`input[name=player][value="${p}"]`).check();
  await page.locator('#max-plies').fill('20');
  await page.getByRole('button', { name: 'Start tournament' }).click();
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-state', 'done', { timeout: 600_000 });

  expect(hits, 'requests that tried to leave the browser').toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('A24 negative: offline, a model that was never downloaded fails closed with a visible message', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await routeModels(ctx);
  const page = await ctx.newPage();
  await page.goto(server.url); // one online visit keeps the app shell, but no model is downloaded
  await expect(page.getByRole('link', { name: 'Play' }).first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await goOffline(ctx);
  await page.goto(`${server.url}#/play?opponent=preset:smollm2-360m`);
  await expect(page.getByTestId('offline')).toBeVisible();
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'error', { timeout: 60_000 });
  await expect(page.getByTestId('notice')).not.toBeEmpty();
  await ctx.close();
});
