// A39 — the arena's player picker, redesigned (owner request): every player is a chip sized to its
// name, with its Experimental tag inside it on the same line; the note on experimental models sits
// with its group, above the chips; a live line says how many players are picked and how many games Start
// would run. On a phone and a desktop.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, openApp, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

async function layout(page: Page) {
  return page.locator('fieldset.players').evaluate((root) => {
    const r = (e: Element) => e.getBoundingClientRect();
    const chips = [...root.querySelectorAll<HTMLElement>('label.chip')].map((c) => {
      const box = r(c); const name = c.querySelector('.chip-text')!; const badge = c.querySelector('.badge');
      const lines = Math.round(r(name).height / parseFloat(getComputedStyle(name).lineHeight));
      return { value: c.querySelector('input')!.value, inside: !badge || (r(badge).left >= box.left && r(badge).right <= box.right + 0.5 && r(badge).top >= box.top && r(badge).bottom <= box.bottom + 0.5),
        overflow: c.scrollWidth > c.clientWidth + 1 || r(name).right > box.right, lines, experimental: !!badge, width: box.width, nameWidth: r(name).width };
    });
    const note = root.querySelector('[data-testid=arena-model-note]')!;
    const group = note.closest('fieldset')!;
    const legend = group.querySelector('legend')!; const firstChip = group.querySelector('label.chip')!;
    return { chips, noteBetween: r(note).top >= r(legend).top - 1 && r(note).bottom <= r(firstChip).top + 1, noteLeft: Math.abs(r(note).left - r(firstChip).left) };
  });
}

for (const [name, vp] of Object.entries(VIEWPORTS)) {
  test(`A39 arena chips (${name}): each player a chip sized to its name, the tag inside it, the note under its heading`, async () => {
    const { page, errors } = await openApp(browser, `${server.url}#/arena`, vp);
    await expect(page.locator('label.chip').first()).toBeVisible();
    const l = await layout(page);
    expect(l.chips.length).toBeGreaterThanOrEqual(10);
    expect(await page.locator('fieldset.players label.check').count()).toBe(0); // the old checkbox grid is gone
    for (const c of l.chips) {
      expect(c.inside, `${c.value}: tag inside its chip`).toBe(true);
      expect(c.overflow, `${c.value}: name inside its chip`).toBe(false);
      if (name === 'desktop') expect(c.lines, `${c.value}: name on one line`).toBe(1);
      expect(c.width, `${c.value}: chip sized to its content, not a grid column`).toBeLessThan(vp.width - 32);
    }
    expect(l.chips.some((c) => c.experimental)).toBe(true);
    expect(l.noteBetween).toBe(true);
    expect(l.noteLeft).toBeLessThan(2);
    // a chip is at least a tap target tall on a phone (44 px), a pointer target on a desktop (36 px)
    for (const box of await page.locator('label.chip').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(name === 'phone' ? 44 : 36);
    expect(errors).toEqual([]);
  });
}

test('A39 arena chips: a live line says how many players are picked and how many games Start would run', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/arena`);
  const line = page.getByTestId('arena-selection');
  await expect(page.locator('label.chip').first()).toBeVisible(); // the screen is drawn
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  await expect(line).toHaveText('Pick one more player.');
  for (const p of ['ladder:L0', 'ladder:L1', `preset:${DEFAULT_MODEL}`]) await page.locator(`label[for="p-${p}"]`).click();
  await expect(line).toHaveText('3 players, 6 games');
  await page.locator('#games-per-pair').fill('4');
  await expect(line).toHaveText('3 players, 12 games');
  await page.locator('label[for="p-engine:gambit:easy"]').click();
  await expect(line).toHaveText('4 players, 24 games');
  await expect(page.locator('label[for="p-engine:gambit:easy"]')).toHaveCSS('border-color', /.+/);
  expect(await page.locator('input[value="engine:gambit:easy"]').isChecked()).toBe(true);
  expect(errors).toEqual([]);
});

test('A39 arena chips: a run folds the players to one line naming who plays; it opens again to change them', async () => {
  const { page, errors } = await openApp(browser, `${server.url}#/arena`);
  await expect(page.locator('label.chip').first()).toBeVisible();
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L0', 'ladder:L1']) await page.locator(`label[for="p-${p}"]`).click();
  await page.locator('#max-plies').fill('10');
  await page.getByTestId('arena-start').click();
  await expect(page.getByTestId('players-panel')).not.toHaveAttribute('open', '');
  await expect(page.getByTestId('picked-names')).toHaveText('Starter bot, Beginner bot');
  await expect(page.locator('label.chip').first()).toBeHidden();
  await expect(page.getByTestId('arena-status')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  await page.getByTestId('players-panel').locator('summary').click();
  await expect(page.locator('label[for="p-ladder:L2"]')).toBeVisible();
  expect(errors).toEqual([]);
});
