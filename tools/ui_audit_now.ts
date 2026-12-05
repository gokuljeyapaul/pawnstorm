// Development aid for S6: run ui-validate (tests/ui/validator.ts) on screens as they are, without
// the ?ui-state= hook, and print the violations per screen. Not a test; A31 is ui-audit.spec.ts.
//   npx tsx tools/ui_audit_now.ts [dist-test] [phone|desktop] [light|dark] [#/hash ...]
import { chromium } from 'playwright';
import personality from '../docs/personality.json' with { type: 'json' };
import { audit, type AuditConfig } from '../tests/ui/validator';
import { startServer, routeModels } from '../tests/e2e/ui';

const [root = 'dist-test', vp = 'phone', scheme = 'light', ...hashes] = process.argv.slice(2);
const viewport = vp === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 };
const site = await startServer({ root });
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme as 'light' | 'dark' });
  await routeModels(ctx);
  await ctx.addInitScript('globalThis.__name = (f) => f'); // tsx keeps function names with a helper the page lacks
  const page = await ctx.newPage();
  const targets = hashes.length ? hashes : personality.screens.map((s) => `#${s.path}`);
  for (const hash of targets) {
    await page.goto(`${site.url}${hash}`);
    await page.waitForTimeout(1500);
    const route = hash.slice(1).split('?')[0].replace('/watch', '/play');
    const screen = personality.screens.find((s) => s.path === route) ?? personality.screens[0];
    const v = await page.evaluate(audit, { scheme, viewport: vp, primary: screen.primary, personality } as unknown as AuditConfig);
    const by = new Map<string, number>();
    for (const x of v) by.set(x.check, (by.get(x.check) ?? 0) + 1);
    console.log(`${hash} (${vp}, ${scheme}): ${v.length} violation(s) ${JSON.stringify(Object.fromEntries(by))}`);
    for (const x of v.slice(0, 12)) console.log(`  ${x.check}: ${x.detail} @ ${x.where}`);
  }
} finally { await browser.close(); await site.close(); }
