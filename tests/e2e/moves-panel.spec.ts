// The move list is an accordion: closed by default, its header shows how many moves and the last one,
// so playing on a phone does not make the page grow and push the board up. Opening it shows every move.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, tapMove } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

const plies = async (page: import('@playwright/test').Page) => Number(await page.getByTestId('board').getAttribute('data-plies'));

test('A10 moves accordion: closed while you play, the page does not grow, the header shows the last move', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/play?opponent=ladder:L0&seed=7`); // fixed seed: the random bot's replies repeat, so every move below stays legal
  const human = () => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 30_000 });
  await human();
  const panel = page.getByTestId('moves');
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((d) => (d as HTMLDetailsElement).open), 'closed by default').toBe(false);

  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(2);
  await human();
  const heightAfterOne = await page.evaluate(() => document.documentElement.scrollHeight);
  const boardTop = await page.getByTestId('board').evaluate((b) => b.getBoundingClientRect().top + scrollY);
  for (const [from, to] of [['g1', 'f3'], ['f1', 'c4'], ['b1', 'c3'], ['d2', 'd3']]) {
    const n = await plies(page);
    await tapMove(page, from, to);
    await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(n + 2);
    if (await page.getByTestId('status').getAttribute('data-turn') === 'over') break;
    await human();
  }
  expect(await page.evaluate(() => document.documentElement.scrollHeight), 'page height stays put as moves are added').toBeLessThanOrEqual(heightAfterOne + 8);
  expect(await page.getByTestId('board').evaluate((b) => b.getBoundingClientRect().top + scrollY)).toBe(boardTop);

  const n = await plies(page);
  const summary = panel.locator('summary');
  await expect(summary).toContainText(String(n));
  const lastSan = await page.getByTestId('move-list').locator('li').last().locator('.mv').textContent();
  await expect(summary).toContainText(lastSan!.trim().split(' ').pop()!);

  await summary.click();
  await expect(page.getByTestId('move-list').locator('li')).toHaveCount(n);
  await expect(page.getByTestId('move-list').locator('li').first()).toBeVisible();
  await page.close();
});

test('A10 phone board: edge to edge, starting right under the header', async () => {
  for (const width of [360, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.goto(`${server.url}#/play?opponent=ladder:L0`);
    await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 30_000 });
    const box = (await page.getByTestId('board').boundingBox())!;
    expect(Math.round(box.width), `board width at ${width}px`).toBe(width);
    expect(Math.round(box.x)).toBe(0);
    const headerBottom = await page.locator('header').evaluate((e) => e.getBoundingClientRect().bottom);
    expect(box.y - headerBottom, 'space between the header and the board').toBeLessThanOrEqual(40);
    await expect(page.locator('h1')).toBeVisible(); // the title (who you play) stays, just smaller
    await page.close();
  }
});
