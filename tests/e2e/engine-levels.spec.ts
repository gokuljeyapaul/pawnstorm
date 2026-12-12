// A36 — engine levels in real Chromium: the player lists offer the engine at four levels; max thinks
// on several threads when the page is cross-origin isolated, and on one thread when it is not; the
// arena (benchmarks, repeatable) offers the three fixed-budget levels only.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, tapMove, plies } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let isolated: Served; let plain: Served;
test.beforeAll(async () => { isolated = await startServer(); plain = await startServer({ headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await isolated?.close(); await plain?.close(); });
test.describe.configure({ timeout: 3 * 60_000 });

const LEVELS = ['engine:gambit:easy', 'engine:gambit:medium', 'engine:gambit', 'engine:gambit:max'];
const engineOptions = async (page: Page, id: string) => {
  await expect(page.locator(`select#${id}`)).toBeVisible();
  return page.locator(`select#${id} optgroup[label="Built-in engine"] option`).evaluateAll((os) => os.map((o) => [(o as HTMLOptionElement).value, o.textContent]));
};

test('A36 levels: the player lists offer the engine at four levels', async () => {
  const { page, errors } = await openApp(browser, `${isolated.url}#/play?opponent=ladder:L0`);
  expect(await engineOptions(page, 'pick-opponent')).toEqual([
    ['engine:gambit:easy', 'gambit engine (easy)'], ['engine:gambit:medium', 'gambit engine (medium)'],
    ['engine:gambit', 'gambit engine (strong)'], ['engine:gambit:max', 'gambit engine (max)'],
  ]);
  await page.goto(`${isolated.url}#/watch?white=ladder:L0&black=ladder:L0`);
  expect((await engineOptions(page, 'pick-white')).map(([v]) => v)).toEqual(LEVELS);
  expect(errors).toEqual([]);
});

async function playMax(page: Page) {
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 60_000 });
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 60_000 }).toBe(2);
  await page.locator('details[data-how] summary').first().click();
  return Number(await page.getByTestId('threads').getAttribute('data-threads'));
}

test('A36 levels: max plays on several threads when the page is isolated', async () => {
  const { page, errors } = await openApp(browser, `${isolated.url}#/play?opponent=engine:gambit:max`);
  await expect(page.locator('h1')).toHaveText('You vs gambit engine (max)');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const cores = await page.evaluate(() => navigator.hardwareConcurrency);
  expect(await playMax(page)).toBe(Math.max(1, Math.min(4, cores - 1)));
  expect(errors).toEqual([]);
});

test('A36 levels: max still plays, on one thread, when the page is not isolated', async () => {
  const { page, errors } = await openApp(browser, `${plain.url}?nosw=1#/play?opponent=engine:gambit:max`);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  expect(await playMax(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('A36 levels: the arena offers the repeatable levels only', async () => {
  const { page } = await openApp(browser, `${isolated.url}#/arena`);
  for (const v of ['engine:gambit:easy', 'engine:gambit:medium', 'engine:gambit']) await expect(page.locator(`input[name=player][value="${v}"]`)).toHaveCount(1);
  await expect(page.locator('input[name=player][value="engine:gambit:max"]')).toHaveCount(0);
});
