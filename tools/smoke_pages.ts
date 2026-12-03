// Live-site smoke for the `pages` workflow: npm run smoke:pages -- <url>
// S0 scope: the app shell loads under the subpath with no failed requests or console errors,
// shows the app name from src/copy.json, and the test-only arena entry is absent (A26).
// S1 extends this to the full A33 checks (service worker scope, cross-origin isolation after
// reload, deep links, a legal move with the smallest preset).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const copy = JSON.parse(readFileSync(path.join(ROOT, 'src/copy.json'), 'utf8')) as { app: { name: string } };

export async function smoke(url: string): Promise<string[]> {
  const base = url.endsWith('/') ? url : url + '/';
  const problems: string[] = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    const res = await page.goto(base, { waitUntil: 'networkidle' });
    if (!res || !res.ok()) problems.push(`app shell: HTTP ${res?.status()}`);
    const h1 = await page.locator('h1').first().textContent({ timeout: 10000 }).catch(() => null);
    if (h1?.trim() !== copy.app.name) problems.push(`app name: expected "${copy.app.name}", got ${JSON.stringify(h1)}`);
    // A static host may answer an unknown path with 404 or with an SPA fallback to the shell;
    // either is fine as long as the test-only arena entry itself is not served.
    const arena = await page.request.get(base + 'arena.html');
    if (arena.ok() && /arena|__pawnstorm/i.test(await arena.text())) problems.push(`test hook entry arena.html is served (HTTP ${arena.status()}); it must be absent from the production build`);
  } finally {
    await browser.close();
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const url = process.argv[2];
  if (!url) { console.error('usage: npm run smoke:pages -- <url>'); process.exit(2); }
  smoke(url).then((p) => {
    if (p.length) { console.error(`smoke:pages FAILED for ${url}\n  ${p.join('\n  ')}`); process.exit(1); }
    console.log(`smoke:pages OK: ${url}`);
  }).catch((e) => { console.error(e); process.exit(1); });
}
