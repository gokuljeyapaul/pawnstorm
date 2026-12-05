// Development aid for S6: full-page screenshots of screens in ?ui-state= states from a test build.
//   npx tsx tools/ui_shots.ts <out-dir> '#/arena?ui-state=results@phone' ...
import { chromium } from 'playwright';
import { startServer, routeModels } from '../tests/e2e/ui';
const site = await startServer({ root: process.env.PAWNSTORM_UI_ROOT ?? 'dist-test' });
const browser = await chromium.launch();
const out = process.argv[2];
for (const spec of process.argv.slice(3)) {
  const [hash, vp] = spec.split('@');
  const ctx = await browser.newContext({ viewport: vp === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await routeModels(ctx);
  const page = await ctx.newPage();
  await page.goto(`${site.url}${hash}`);
  await page.waitForSelector('body[data-ui-state]', { timeout: 60000 }).catch(() => {});
  const name = hash.replace(/[^a-z_]+/gi, '-') + vp;
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  console.log(name);
  await ctx.close();
}
await browser.close(); await site.close();
