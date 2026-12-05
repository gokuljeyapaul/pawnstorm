// O07 "before" half: every screen as it looked before the UI/UX slice (S6), from the production
// build, at phone (390×844) and desktop (1280×800), light and dark. Run once on the pre-S6 build.
//   npx tsx tools/ui_before.ts [out-dir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { startServer, routeModels } from '../tests/e2e/ui';

const out = process.argv[2] ?? 'docs/evidence/S6/owner/before';
mkdirSync(out, { recursive: true });
const site = await startServer({ root: 'dist', headers: 'none' });
const browser = await chromium.launch();
const screens: [string, string][] = [
  ['home', '#/'],
  ['game', '#/play?opponent=preset:lfm2.5-230m-chess'],
  ['coach', '#/coach?opponent=preset:lfm2.5-230m-chess&coach=rules'],
  ['models', '#/models'],
  ['arena', '#/arena'],
  ['leaderboard', '#/leaderboard'],
];
try {
  for (const [vp, viewport] of Object.entries({ phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } })) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      await routeModels(ctx);
      const page = await ctx.newPage();
      await page.goto(site.url);
      await page.waitForTimeout(1500); // the one-time isolation reload
      for (const [id, hash] of screens) {
        await page.goto(`${site.url}${hash}`);
        await page.waitForTimeout(id === 'game' || id === 'coach' ? 6000 : 1000);
        await page.screenshot({ path: path.join(out, `${id}-${vp}-${scheme}.png`), fullPage: true });
      }
      await ctx.close();
      console.log(`${vp} ${scheme}: done`);
    }
  }
} finally {
  await browser.close();
  await site.close();
}
