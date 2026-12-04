// Owner-visual screenshots (O rows): play and watch at phone (390×844) and desktop (1280×800) size,
// from the test build with the real default model. npx tsx tools/owner_shots.ts <out-dir>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { startServer, routeModels, tapMove, plies } from '../tests/e2e/ui';
import { DEFAULT_OPPONENT } from '../src/players/preset';

const out = process.argv[2] ?? 'docs/evidence/S1/owner';
mkdirSync(out, { recursive: true });
const server = await startServer();
const browser = await chromium.launch();
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const wait = async (f: () => Promise<boolean>, ms = 180_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return; await new Promise((r) => setTimeout(r, 300)); } throw new Error('timed out'); };
try {
  for (const [name, viewport] of Object.entries(sizes)) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
      await routeModels(ctx);
      const page = await ctx.newPage();
      await page.goto(`${server.url}#/`);
      await page.screenshot({ path: path.join(out, `home-${name}-${scheme}.png`), fullPage: true });
      await page.goto(`${server.url}#/play?opponent=${DEFAULT_OPPONENT}&seed=7`);
      await page.locator('[data-testid=status][data-turn=human]').waitFor({ timeout: 180_000 });
      for (const [from, to] of [['e2', 'e4'], ['g1', 'f3'], ['f1', 'c4']]) {
        const n = await plies(page);
        await tapMove(page, from, to);
        await wait(async () => (await plies(page)) >= n + 2 || (await page.getByTestId('notice').textContent())!.length > 0);
        await page.locator('[data-testid=status][data-turn=human], [data-testid=result]:not([hidden])').first().waitFor();
      }
      await page.screenshot({ path: path.join(out, `play-${name}-${scheme}.png`), fullPage: true });
      await page.goto(`${server.url}#/watch?white=${DEFAULT_OPPONENT}&black=${DEFAULT_OPPONENT}&speed=fast&seed=7`);
      await page.getByRole('button', { name: 'Start match' }).click();
      await wait(async () => (await plies(page)) >= 12);
      await page.getByRole('button', { name: 'Pause match' }).click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(out, `watch-${name}-${scheme}.png`), fullPage: true });
      await ctx.close();
      console.log(`${name} ${scheme}: done`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
