// A37 — colour themes in real Chromium: Settings (behind the header gear) offers the themes; a choice recolours the app and the
// board at once, stays after a reload and goes with "Clear all data"; and every theme passes the
// in-repo ui-validate (profile "full", its own palette) on the home and game screens, phone, light and dark.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import personality from '../../docs/personality.json' with { type: 'json' };
import { audit, type AuditConfig } from '../ui/validator';
import { startServer, openApp, routeModels } from './ui';
import type { Served } from '../../tools/harness';

type Pal = Record<string, string>;
interface Theme { id: string; palette: { light: Pal; dark: Pal }; art: Record<string, string> }
const themes = ((personality as unknown as { themes?: Theme[] }).themes ?? []);

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 120_000 });

const rgbOf = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

test('A37 themes: Settings offers the themes, and a choice recolours the board and stays', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/`);
  await page.getByRole('button', { name: 'Settings' }).click();
  const select = page.getByLabel('Theme');
  expect(await select.locator('option').evaluateAll((os) => os.map((o) => [(o as HTMLOptionElement).value, o.textContent]))).toEqual([
    ['violet', 'Violet'], ['forest', 'Forest'], ['ocean', 'Ocean'], ['high-contrast', 'High contrast'], ['colour-safe', 'Colour-safe'],
  ]);
  await select.selectOption('colour-safe');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'colour-safe');
  const safe = themes.find((t) => t.id === 'colour-safe')!;
  await page.goto(`${server.url}#/watch?white=ladder:L0&black=ladder:L0`);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'colour-safe');
  await expect(page.locator('[data-square="a1"]')).toHaveCSS('background-color', rgbOf(safe.art['sq-dark']));
  await expect(page.locator('[data-square="h1"]')).toHaveCSS('background-color', rgbOf(safe.art['sq-light'])); // light square on the right
  expect(errors).toEqual([]);
});

test('A37 themes: Clear all data puts back the default theme', async () => {
  const { page } = await openApp(browser, `${server.url}#/`);
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Theme').selectOption('forest');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'forest');
  await page.getByRole('button', { name: 'Clear all data' }).click();
  await expect(page.getByTestId('cleared')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  await expect(page.getByLabel('Theme')).toHaveValue('violet');
});

const SCREENS = [{ path: '/', state: 'default', primary: 'Play' }, { path: '/play', state: 'human_turn', primary: null }];
for (const t of themes) {
  for (const scheme of ['light', 'dark'] as const) {
    for (const s of SCREENS) {
      test(`A37 themes: ui-validate ${t.id} ${s.state} phone ${scheme}`, async () => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, deviceScaleFactor: 1, reducedMotion: 'reduce' });
        await ctx.addInitScript((id) => localStorage.setItem('pawnstorm:theme', id), t.id);
        await routeModels(ctx);
        const page = await ctx.newPage();
        await page.goto(`${server.url}#${s.path}?ui-state=${s.state}`);
        await expect(page.locator('body')).toHaveAttribute('data-ui-state', s.state, { timeout: 30_000 });
        await expect(page.locator('html')).toHaveAttribute('data-theme', t.id);
        const cfg = { scheme, viewport: 'phone', primary: s.primary, personality: { ...personality, palette: t.palette } } as unknown as AuditConfig;
        const violations = await page.evaluate(audit, cfg);
        await ctx.close();
        expect(violations).toEqual([]);
      });
    }
  }
}
