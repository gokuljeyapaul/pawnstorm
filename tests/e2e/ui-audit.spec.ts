// A31 — every screen in docs/personality.json, in every listed state (driven by the test-only
// `?ui-state=` hook), at 390×844 and 1280×800 in light and dark, passes the in-repo ui-validate
// (tests/ui/validator.ts, profile "full") with zero violations; every tab stop shows a focus ring;
// and the validator's calibration self-test catches each seeded mistake and passes a clean page.
// One JUnit case per cell; each cell's report goes to $PAWNSTORM_UI_EVIDENCE/ui-audit/<cell>.json
// (the slice's evidence folder in an evidence run, test-results/ otherwise). With PAWNSTORM_UI_GALLERY set,
// a representative state per screen is photographed there (the S6 owner gallery, O07).
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import personality from '../../docs/personality.json' with { type: 'json' };
import { audit, focusRings, type AuditConfig, type Violation } from '../ui/validator';
import { CLEAN, SEEDED } from '../ui/selftest';
import { startServer, routeModels } from './ui';
import type { Served } from '../../tools/harness';

const EVIDENCE = process.env.PAWNSTORM_UI_EVIDENCE ?? 'test-results/ui';
const OUT = path.join(EVIDENCE, 'ui-audit');
const GALLERY = process.env.PAWNSTORM_UI_GALLERY;
mkdirSync(OUT, { recursive: true });
if (GALLERY) mkdirSync(GALLERY, { recursive: true });

const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } } as const;
const SCHEMES = ['light', 'dark'] as const;
/** the state photographed for the gallery, matching the "before" shots */
const SHOWCASE: Record<string, string> = { home: 'default', game: 'human_turn', coach: 'verified_hint', models: 'list', arena: 'results', leaderboard: 'ratings' };

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(process.env.PAWNSTORM_UI_ROOT ? { root: process.env.PAWNSTORM_UI_ROOT } : {}); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 120_000 });

const cfg = (scheme: 'light' | 'dark', viewport: 'phone' | 'desktop', primary: string | null): AuditConfig =>
  ({ scheme, viewport, primary, personality: personality as unknown as AuditConfig['personality'] });

/** Open a screen in a state: the hook sets body[data-ui-state] once the state is on screen. */
async function openState(vp: keyof typeof VIEWPORTS, scheme: 'light' | 'dark', screenPath: string, state: string) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], colorScheme: scheme, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await routeModels(ctx);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}#${screenPath}?ui-state=${state}`);
  await expect(page.locator('body'), `the ?ui-state=${state} hook put ${screenPath} in that state`).toHaveAttribute('data-ui-state', state, { timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, errors };
}

for (const screen of personality.screens) {
  for (const state of screen.states) {
    for (const vp of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]) {
      for (const scheme of SCHEMES) {
        const cell = `${screen.id}-${state}-${vp}-${scheme}`;
        test(`A31 ui-validate ${cell}`, async () => {
          const { ctx, page, errors } = await openState(vp, scheme, screen.path, state);
          const violations = await page.evaluate(audit, cfg(scheme, vp, screen.primary));
          writeFileSync(path.join(OUT, `${cell}.json`), JSON.stringify({ cell, screen: screen.id, path: screen.path, state, viewport: VIEWPORTS[vp], scheme, profile: 'full', violations }, null, 2) + '\n');
          if (GALLERY && SHOWCASE[screen.id] === state) await page.screenshot({ path: path.join(GALLERY, `${screen.id}-${vp}-${scheme}.png`), fullPage: true });
          await ctx.close();
          expect(violations, `${cell}: ${violations.length} violation(s)`).toEqual([]);
          expect(errors).toEqual([]);
        });
      }
    }
  }
}

// A38: the same audit at a tablet and a large desktop, so nothing breaks between phone and laptop.
// A tablet is a touch screen, so it is held to the phone's rules (tap targets, height budget).
const WIDER = { tablet: { size: { width: 820, height: 1180 }, rules: 'phone' }, wide: { size: { width: 1600, height: 1000 }, rules: 'desktop' } } as const;
for (const screen of personality.screens) {
  for (const [vp, w] of Object.entries(WIDER)) {
    for (const scheme of SCHEMES) {
      const cell = `${screen.id}-${SHOWCASE[screen.id]}-${vp}-${scheme}`;
      test(`A38 ui-validate ${cell}`, async () => {
        const ctx = await browser.newContext({ viewport: w.size, colorScheme: scheme, deviceScaleFactor: 1, reducedMotion: 'reduce' });
        await routeModels(ctx);
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${server.url}#${screen.path}?ui-state=${SHOWCASE[screen.id]}`);
        await expect(page.locator('body')).toHaveAttribute('data-ui-state', SHOWCASE[screen.id], { timeout: 30_000 });
        await page.evaluate(() => document.fonts.ready);
        const violations = await page.evaluate(audit, cfg(scheme, w.rules, screen.primary));
        writeFileSync(path.join(OUT, `${cell}.json`), JSON.stringify({ cell, screen: screen.id, path: screen.path, state: SHOWCASE[screen.id], viewport: w.size, scheme, profile: 'full', violations }, null, 2) + '\n');
        await ctx.close();
        expect(violations, `${cell}: ${violations.length} violation(s)`).toEqual([]);
        expect(errors).toEqual([]);
      });
    }
  }
}

for (const screen of personality.screens) {
  test(`A31 every tab stop shows a focus ring: ${screen.id}`, async () => {
    const state = SHOWCASE[screen.id];
    const { ctx, page } = await openState('desktop', 'light', screen.path, state);
    const missing = await focusRings(page);
    await ctx.close();
    expect(missing).toEqual([]);
  });
}

test('A31 calibration self-test: a clean page passes and every seeded mistake is caught', async () => {
  const ctx = await browser.newContext({ viewport: VIEWPORTS.phone, colorScheme: 'light', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const log: string[] = [];
  const run = async (html: string): Promise<Violation[]> => {
    await page.setContent(html);
    return [...await page.evaluate(audit, cfg('light', 'phone', 'Start tournament')), ...await focusRings(page)];
  };
  const clean = await run(CLEAN);
  log.push(`clean page: ${clean.length} violation(s)${clean.length ? ` ${JSON.stringify(clean)}` : ''}`);
  const missed: string[] = [];
  for (const [check, html] of Object.entries(SEEDED)) {
    const found = await run(html);
    const hit = found.filter((v) => v.check === check);
    log.push(`seeded ${check}: ${hit.length ? 'caught' : 'MISSED'} (${hit.map((v) => `${v.detail} @ ${v.where}`).join('; ') || 'none'})`);
    if (!hit.length) missed.push(check);
  }
  await ctx.close();
  writeFileSync(path.join(EVIDENCE, 'ui-selftest.log'), log.join('\n') + '\n');
  expect(clean).toEqual([]);
  expect(missed, 'seeded checks the validator failed to catch').toEqual([]);
});
