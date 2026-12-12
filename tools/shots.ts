// dev tool (not the product): screenshots of every screen at several widths, for review
import { chromium } from 'playwright';
import { startServer, routeModels } from '../tests/e2e/ui';
const out = process.argv[2]; const scheme = (process.argv[3] ?? 'dark') as 'dark' | 'light';
const screens: [string, string][] = (process.env.SCREENS ?? '').split(' ').filter(Boolean).map((x) => [x.replace(/[^a-z_]/gi, '-'), x]) as [string, string][];
const sizes: Record<string, { width: number; height: number }> = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1280, height: 800 }, wide: { width: 1600, height: 1000 } };
const only = process.argv[4]?.split(',');
const s = await startServer();
const b = await chromium.launch();
for (const [vn, vp] of Object.entries(sizes)) {
  if (only && !only.includes(vn)) continue;
  const ctx = await b.newContext({ viewport: vp, colorScheme: scheme, deviceScaleFactor: 1 });
  await routeModels(ctx);
  const p = await ctx.newPage();
  for (const [n, path] of screens) {
    await p.goto(`${s.url}${path}`); await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}/${n}-${vn}.png`, fullPage: true });
  }
  await ctx.close();
}
await b.close(); await s.close();
