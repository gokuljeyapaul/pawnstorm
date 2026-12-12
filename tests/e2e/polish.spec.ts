// A38 — the polish pass (owner request 2026-12-12), in real Chromium:
// - Settings sits behind a gear button at the top right of the header on every screen, not on home;
// - text is set in the bundled Inter and headings in the bundled Fraunces, served by the app itself;
// - the ladder bots are named for players (Starter, Beginner, Casual, Improver bot), the opponent
//   list runs from weakest to strongest, and the chosen player's one-line description shows;
// - preset models show their names, not file ids;
// - "Add model" says where each way of adding a model works.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 120_000 });

const SCREENS = ['#/', '#/play?opponent=ladder:L1', '#/watch?white=ladder:L0&black=ladder:L0', '#/models', '#/arena', '#/leaderboard'];

for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`A38 Settings: a gear at the top right of every screen opens Settings (${vp.width}px)`, async () => {
    const { page, errors } = await openApp(browser, `${server.url}#/`, vp);
    for (const s of SCREENS) {
      await page.goto(`${server.url}${s}`);
      const gear = page.getByRole('banner').getByRole('button', { name: 'Settings' });
      await expect(gear).toBeVisible();
      const box = (await gear.boundingBox())!;
      const brand = (await page.getByRole('banner').getByRole('link', { name: 'pawnstorm' }).boundingBox())!;
      expect(Math.abs(box.y - brand.y), 'the gear sits on the brand\'s row').toBeLessThan(24);
      expect(vp.width - (box.x + box.width), 'the gear is at the right edge of the header').toBeLessThan(vp.width > 1104 ? (vp.width - 1104) / 2 + 40 : 40);
      await gear.click();
      const dialog = page.getByRole('dialog', { name: 'Settings' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Theme')).toBeVisible();
      await expect(dialog.getByLabel('Keep downloaded models')).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Clear all data' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
    await page.goto(`${server.url}#/`);
    await expect(page.locator('main details.settings, main [data-testid=settings]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('A38 Settings: a theme picked in the gear panel applies at once and stays', async () => {
  const { page } = await openApp(browser, `${server.url}#/arena`);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog').getByLabel('Theme').selectOption('ocean');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean');
});

test('A38 fonts: Inter for text and Fraunces for headings, loaded from the app itself', async () => {
  const { page, context } = await openApp(browser, `${server.url}#/`);
  const fonts: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'font') fonts.push(r.url()); });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter Variable"?/);
  expect(await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?Fraunces Variable"?/);
  expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"') && document.fonts.check('32px "Fraunces Variable"'))).toBe(true);
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')).sort())).toEqual(expect.arrayContaining(['Fraunces Variable', 'Inter Variable']));
  expect(fonts.length).toBeGreaterThan(0);
  for (const f of fonts) expect(f.startsWith(server.url), `${f} comes from the app`).toBe(true);
  await context.close();
});

test('A38 players: bots are named for players, the list runs weakest to strongest, and a line says what the pick does', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/play?opponent=ladder:L1`);
  const pick = page.locator('select#pick-opponent');
  await expect(pick).toBeVisible();
  const groups = await pick.locator('optgroup').evaluateAll((gs) => gs.map((g) => (g as HTMLOptGroupElement).label));
  expect(groups.indexOf('Bots')).toBe(0);
  expect(groups.indexOf('Built-in engine')).toBe(groups.length - 1);
  expect(await pick.locator('optgroup[label="Bots"] option').evaluateAll((os) => os.map((o) => [(o as HTMLOptionElement).value, o.textContent]))).toEqual([
    ['ladder:L0', 'Starter bot'], ['ladder:L1', 'Beginner bot'], ['ladder:L2', 'Casual bot'], ['ladder:L3', 'Improver bot'],
  ]);
  expect(await pick.locator('optgroup[label="Built-in engine"] option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value)))
    .toEqual(['engine:gambit:easy', 'engine:gambit:medium', 'engine:gambit', 'engine:gambit:max']);
  await expect(page.getByTestId('pick-opponent-about')).toHaveText('Grabs any piece it can, but never plans ahead.');
  await expect(page.locator('h1')).toHaveText('You vs Beginner bot');
  await pick.selectOption('preset:lfm2.5-230m-chess');
  await expect(page.locator('h1')).toHaveText('You vs LFM2.5 230M Chess');
  await expect(page.getByTestId('pick-opponent-about')).toContainText('trained on chess');
  expect(await pick.locator('optgroup[label="Language models"] option').allTextContents()).not.toContain('lfm2.5-230m-chess');
  expect(errors).toEqual([]);
});

test('A38 arena: players are grouped as in the opponent list, with plain bot names', async () => {
  const { page } = await openApp(browser, `${server.url}#/arena`);
  await expect(page.locator('fieldset.players fieldset legend').first()).toBeVisible();
  const legends = await page.locator('fieldset.players fieldset legend').allTextContents();
  expect(legends).toEqual(['Bots', 'Language models', 'Built-in engine']);
  await expect(page.locator('label[for="p-ladder:L2"]')).toContainText('Casual bot');
  await expect(page.getByText('Ladder L0')).toHaveCount(0);
});

test('A38 add model: each way says what it needs and where it works', async () => {
  const { page } = await openApp(browser, `${server.url}#/models`);
  await page.getByText('Add model', { exact: true }).click();
  await expect(page.getByTestId('hf-help')).toContainText('.gguf');
  await expect(page.getByTestId('file-help')).toContainText('never leaves this device');
  const server_ = page.getByTestId('server-help');
  await expect(server_).toContainText('localhost');
  await expect(server_).toContainText('OLLAMA_ORIGINS');
  await expect(server_).toContainText('https');
});
