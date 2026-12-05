// Owner-visual screenshots for O04: a guided game with a hint at each level and a blunder flag, with
// the rule-based coach and with a coach SLM (SmolLM2-360M), at phone (390×844) and desktop
// (1280×800) size, light and dark. Real models from the verified cache.
//   npx tsx tools/owner_shots_coach.ts [out-dir]
import { chromium, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { startServer, routeModels, tapMove } from '../tests/e2e/ui';

const out = process.argv[2] ?? 'docs/evidence/S3/owner';
mkdirSync(out, { recursive: true });
const site = await startServer();
const browser = await chromium.launch();
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const coaches = { rules: 'rules', slm: 'preset:smollm2-360m' } as const;

async function hint(page: Page, level: number) {
  await page.getByRole('button', { name: 'Get a hint' }).click();
  await page.locator(`[data-testid=hint][data-level="${level}"]`).waitFor();
}

try {
  for (const [coachName, coach] of Object.entries(coaches)) {
    for (const [name, viewport] of Object.entries(sizes)) {
      for (const scheme of ['light', 'dark'] as const) {
        if (coachName === 'rules' && scheme === 'dark') continue;
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
        ctx.setDefaultTimeout(240_000);
        await routeModels(ctx);
        const page = await ctx.newPage();
        const shot = (what: string) => page.screenshot({ path: path.join(out, `${coachName}-${what}-${name}-${scheme}.png`), fullPage: true });
        // 1.e4 e5 2.Nf3 Nc6 played: a position with something to look at
        await page.goto(`${site.url}#/coach?opponent=preset:lfm2.5-230m-chess&coach=${coach}&moves=e2e4,e7e5,g1f3,b8c6&seed=11`);
        await page.locator('[data-testid=status][data-turn=human]').waitFor();
        for (const level of [1, 2, 3]) { await hint(page, level); await shot(`hint-level${level}`); }
        // a blunder: Ba6 leaves the bishop to the b7 pawn, with nothing defending it
        await tapMove(page, 'f1', 'a6');
        await page.getByTestId('blunder').waitFor({ state: 'visible' });
        await shot('blunder');
        await ctx.close();
        console.log(`${coachName} ${name} ${scheme}: done`);
      }
    }
  }
} finally {
  await browser.close();
  await site.close();
}
