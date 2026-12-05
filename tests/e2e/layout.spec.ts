// A10 — play, watch and results at 360×800, 390×844 and 1280×800: no horizontal overflow,
// touch targets of at least 44 px, and keyboard move entry.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 5 * 60_000 });

const viewports = [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 1280, height: 800 }];
const screens = [
  ['home', '#/'],
  ['play', `#/play?opponent=preset:${DEFAULT_MODEL}`],
  ['watch', `#/watch?white=preset:${DEFAULT_MODEL}&black=preset:${DEFAULT_MODEL}`],
  ['result', `#/play?opponent=preset:${DEFAULT_MODEL}&fen=${encodeURIComponent('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1')}`],
];

for (const vp of viewports) for (const [name, hash] of screens) {
  test(`A10 ${name} at ${vp.width}×${vp.height}: no horizontal overflow, touch targets >= 44 px`, async () => {
    const { page } = await openApp(browser, `${server.url}${hash}`, vp);
    await expect(page.locator('main')).toBeVisible();
    if (name === 'result') {
      await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 120_000 });
      await page.locator('[data-square="a1"]').click();
      await page.locator('[data-square="a8"]').click();
      await expect(page.getByTestId('result')).toBeVisible();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a, select, input, [data-square]')]
      .filter((el) => el.offsetParent !== null)
      // a checkbox or radio is tapped through its label, so the label is the target (as in ui-validate)
      .map((el) => { const r = (el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') ?? el : el).getBoundingClientRect(); return { el: el.getAttribute('data-square') ?? el.textContent?.trim() ?? el.tagName, w: r.width, h: r.height }; })
      .filter((r) => r.w < 44 || r.h < 44));
    expect(small).toEqual([]);
  });
}

test('A10 keyboard move entry plays a move', async () => {
  const { page } = await openApp(browser, `${server.url}#/play?opponent=preset:${DEFAULT_MODEL}`, { width: 390, height: 844 });
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 120_000 });
  await page.getByLabel('Type a move').fill('e4');
  await page.getByLabel('Type a move').press('Enter');
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBe(2);
});
