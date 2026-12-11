// A34 — the built-in gambit engine in real Chromium: the home screen offers it apart from the models, you can
// play it (it answers with legal moves from a background worker, using the network bundled with the
// app, whose checksum the "How this works" panel shows), it takes a seat in the arena, and a damaged
// network file is refused with a clear message instead of a move.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { Board } from '../../src/game/rules';
import { startServer, openApp, tapMove, fen, plies } from './ui';
import type { Served } from '../../tools/harness';

const PINNED = '3869c18c134cf05ee5be5b5e4ddfd89aff8a177258a92f6d90aa6dfa5f5aa206';
let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 5 * 60_000 });

const waitHumanTurn = (page: import('@playwright/test').Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 60_000 });

test('A34 engine: offered on the home screen, apart from the language models, with a play link', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/`);
  const card = page.getByTestId('engine');
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: 'Play the engine' })).toHaveAttribute('href', /opponent=engine%3Agambit/);
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', /opponent=preset(:|%3A)/); // the default opponent is still a language model
  expect(errors).toEqual([]);
});

test('A34 engine: you play the engine; it answers with legal moves and shows its network checksum', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=engine:gambit`);
  await waitHumanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
  await waitHumanTurn(page);
  const b = new Board((await fen(page))!);
  expect(b.turn()).toBe('w');
  await tapMove(page, 'g1', 'f3');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(4);
  await expect(page.getByTestId('notice')).toHaveText('');
  await page.locator('details[data-how] summary').first().click();
  await expect(page.locator('details[data-how]')).toContainText(PINNED);
  expect(errors).toEqual([]);
});

test('A34 engine: a damaged network file is refused with a clear message and no move', async () => {
  const context = await browser.newContext();
  await context.route(/gambit-n4r2[^/]*\.bin$/, async (route) => {
    const res = await route.fetch();
    const body = Buffer.from(await res.body()); body[5000] ^= 0xff;
    await route.fulfill({ response: res, body });
  });
  const page = await context.newPage();
  await page.goto(`${server.url}#/watch?white=engine:gambit&black=ladder:L1`);
  await expect(page.getByTestId('notice')).toContainText(/engine's network file is damaged/i, { timeout: 60_000 });
  expect(await plies(page)).toBe(0);
  await context.close();
});

test('A34 engine: takes a seat in the arena', async () => {
  const { page } = await openApp(browser, `${server.url}#/arena`);
  await expect(page.locator('input[name=player][value="engine:gambit"]')).toHaveCount(1);
});

test('A34 engine: after one visit that never used it, the engine plays with the network blocked (production build)', async () => {
  const site = await startServer({ root: 'dist', headers: 'none' });
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(`${site.url}#/models`);
    // the service worker installs (the page reloads itself once, cross-origin isolated) and keeps every file of the build
    await expect.poll(() => page.evaluate(async () => {
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/gambit-n4r2[^/]*\.bin$/.test(r.url)) return true;
      return false;
    }).catch(() => false), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller).catch(() => false), { timeout: 30_000 }).toBe(true);
    const hits: string[] = [];
    await ctx.route('**/*', (route) => { hits.push(route.request().url()); return route.abort('internetdisconnected'); });
    await ctx.setOffline(true);
    // as in the A24 offline test: a fresh load with the network off first, which the app reports
    await page.goto(site.url);
    await expect(page.getByTestId('offline')).toContainText("You're offline", { timeout: 30_000 });
    await page.goto(`${site.url}#/play?opponent=engine:gambit`);
    await waitHumanTurn(page);
    await tapMove(page, 'e2', 'e4');
    await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
    expect(hits).toEqual([]);
  } finally { await ctx.close(); await site.close(); }
});
