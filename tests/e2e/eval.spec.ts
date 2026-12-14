// A39 — "who's ahead" in real Chromium with the real engine: a bar under the board shows the built-in
// engine's evaluation of the position on the board, from White's side; it follows every move and never
// shows an earlier position's score; a Settings switch hides it and the choice stays; if the engine's
// network is damaged the bar hides and a note says so, with no score shown (fail closed).
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, tapMove, fen, plies } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 5 * 60_000 });

const bar = (page: Page) => page.getByTestId('eval');
/** the bar has a score for exactly the position on the board */
async function scoredNow(page: Page) {
  await expect.poll(async () => (await bar(page).getAttribute('data-state')) === 'ready' && (await bar(page).getAttribute('data-fen')) === (await fen(page)), { timeout: 60_000 }).toBe(true);
}
const QUEEN_UP = 'rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3';
const BLACK_QUEEN_UP = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 0 3';

test('A39 eval: playing, the bar scores each new position, from White\'s side, and follows your moves', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=ladder:L1`);
  await scoredNow(page);
  expect(Math.abs(Number(await bar(page).getAttribute('data-cp')))).toBeLessThan(80);
  await expect(bar(page)).toContainText(/Even game|ahead by \d+\.\d pawns/);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
  await scoredNow(page);
  expect(await bar(page).getAttribute('data-fen')).toBe(await fen(page));
  expect(errors).toEqual([]);
});

test('A39 eval: a queen up shows as a clear lead for that side, in the bar and in words', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=ladder:L1&fen=${encodeURIComponent(QUEEN_UP)}`);
  await scoredNow(page);
  expect(Number(await bar(page).getAttribute('data-share'))).toBeGreaterThan(0.8);
  await expect(bar(page).locator('.eval-text')).toHaveText(/^White is ahead by \d+\.\d pawns$/);
  // the drawn bar matches (after its short slide)
  await expect.poll(async () => { const f = await bar(page).locator('.eval-fill').boundingBox(); const t = await bar(page).locator('.eval-track').boundingBox(); return f!.width / t!.width; }).toBeGreaterThan(0.8);
  const p2 = (await openApp(browser, `${server.url}#/play?opponent=ladder:L1&fen=${encodeURIComponent(BLACK_QUEEN_UP)}`)).page;
  await scoredNow(p2);
  expect(Number(await bar(p2).getAttribute('data-share'))).toBeLessThan(0.2);
  await expect(bar(p2).locator('.eval-text')).toHaveText(/^Black is ahead by \d+\.\d pawns$/);
  expect(errors).toEqual([]);
});

test('A39 eval: watching, the bar never shows an earlier position\'s score, and shows the result at the end', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/watch?white=engine:gambit:easy&black=ladder:L0&speed=normal`);
  await page.getByRole('button', { name: /start/i }).first().click();
  // sample while the game runs: a shown score always belongs to the position it names, which was on the board
  const seen = new Set<string>();
  for (let i = 0; i < 40 && (await page.getByTestId('result').isHidden()); i++) {
    const s = await bar(page).evaluate((e) => ({ state: e.dataset.state, fen: e.dataset.fen, board: document.querySelector<HTMLElement>('[data-testid=board]')!.dataset.fen }));
    if (s.state === 'ready') { expect(s.fen).toBe(s.board); seen.add(s.fen!); }
    await page.waitForTimeout(150);
  }
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 180_000 });
  await expect(bar(page)).toHaveAttribute('data-state', 'over');
  const result = await page.getByTestId('result').getAttribute('data-result');
  await expect(bar(page).locator('.eval-text')).toHaveText(result === '1-0' ? 'White won' : result === '0-1' ? 'Black won' : 'Drawn');
  expect(seen.size).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('A39 eval: the Settings switch hides the bar, and the choice stays after a reload', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=ladder:L1`);
  await scoredNow(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const sw = page.getByLabel("Show who's ahead under the board");
  await expect(sw).toBeChecked();
  await sw.uncheck();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(bar(page)).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 60_000 });
  await expect(bar(page)).toBeHidden();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(sw).not.toBeChecked();
  await sw.check();
  await page.getByRole('button', { name: 'Close' }).click();
  await scoredNow(page);
  expect(errors).toEqual([]);
});

test('A39 eval: with a damaged engine network the bar hides and says so; no score is shown', async () => {
  const context = await browser.newContext();
  await context.route(/gambit-g15-xxl[^/]*\.bin$/, async (route) => {
    const res = await route.fetch();
    const body = Buffer.from(await res.body()); body[5000] ^= 0xff;
    await route.fulfill({ response: res, body });
  });
  const page = await context.newPage();
  await page.goto(`${server.url}#/play?opponent=ladder:L1`);
  await expect(bar(page)).toHaveAttribute('data-state', 'unavailable', { timeout: 60_000 });
  await expect(bar(page)).toContainText(/didn't start/);
  await expect(bar(page).locator('.eval-track')).toBeHidden();
  expect(await bar(page).getAttribute('data-cp')).toBeNull();
  // the game itself goes on: the bots do not need the engine
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
  await expect(bar(page)).toHaveAttribute('data-state', 'unavailable');
  await context.close();
});
