// Owner-visual screenshots for O05: the arena after a small real tournament and a puzzle run, and
// the leaderboard with the bench results loaded, at phone (390×844) and desktop (1280×800) size,
// light and dark; plus the exported plain-text summary. Real models from the verified cache.
//   npx tsx tools/owner_shots_arena.ts [out-dir]
import { chromium, type Page } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { startServer, routeModels } from '../tests/e2e/ui';

const out = process.argv[2] ?? 'docs/evidence/S4/owner';
mkdirSync(out, { recursive: true });
const site = await startServer();
const browser = await chromium.launch();
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
// the bench results, so the leaderboard shows real numbers (stored straight into IndexedDB)
const bench = ['artifacts/bench/S4/tournament.json', ...['ladder-L2', 'preset-lfm2.5-230m-chess', 'preset-smollm2-360m', 'preset-qwen2.5-0.5b'].map((p) => `artifacts/bench/S4/puzzles-${p}.json`)]
  .filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')));

async function seed(page: Page) {
  await page.evaluate((rs) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('pawnstorm-results', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('results', { keyPath: 'id' });
    open.onsuccess = () => { const t = open.result.transaction('results', 'readwrite'); for (const r of rs) t.objectStore('results').put(r); t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); };
  }), bench);
}

try {
  for (const [name, viewport] of Object.entries(sizes)) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme, acceptDownloads: true });
      ctx.setDefaultTimeout(600_000);
      await routeModels(ctx);
      const page = await ctx.newPage();
      const shot = (what: string) => page.screenshot({ path: path.join(out, `${what}-${name}-${scheme}.png`), fullPage: true });
      // a small tournament run live in this tab: two bots and the default model
      await page.goto(`${site.url}#/arena`);
      for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
      for (const p of ['ladder:L0', 'ladder:L1', 'preset:lfm2.5-230m-chess']) await page.locator(`input[name=player][value="${p}"]`).check();
      await page.locator('#max-plies').fill('60');
      await shot('arena-setup');
      await page.getByRole('button', { name: 'Start tournament' }).click();
      await page.getByTestId('arena-status').and(page.locator('[data-state=done]')).waitFor();
      await shot('arena-standings');
      await page.locator('#puzzle-set').selectOption('ci');
      await page.getByRole('button', { name: 'Run puzzles' }).click();
      await page.locator('[data-testid=puzzle-report][data-state=done]').waitFor();
      await shot('arena-puzzles');
      // the leaderboard with the bench results
      await seed(page);
      await page.goto(`${site.url}#/leaderboard`);
      await page.locator('[data-testid=result]').first().waitFor();
      await shot('leaderboard');
      await page.locator('#filter-kind').selectOption('puzzles');
      await shot('leaderboard-puzzles');
      if (name === 'desktop' && scheme === 'light') {
        await page.locator('#filter-kind').selectOption('tournament');
        const big = page.locator('[data-testid=result]', { hasText: 'qwen2.5' }).first();
        const [d] = await Promise.all([page.waitForEvent('download'), big.getByRole('button', { name: 'Export text' }).click()]);
        writeFileSync(path.join(out, 'bench-tournament-summary.txt'), readFileSync((await d.path())!, 'utf8'));
      }
      await ctx.close();
      console.log(`${name} ${scheme}: done`);
    }
  }
} finally {
  await browser.close();
  await site.close();
}
