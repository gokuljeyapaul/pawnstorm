// Live-site smoke for the `pages` workflow: npm run smoke:pages -- <url>
// A33 checks against a live URL: the app shell loads under the subpath with no failed requests or
// console errors and shows the app name; the test-only arena entry is absent (A26); the service
// worker controls the base path and the page is cross-origin isolated after its first reload; a
// deep link opens a game against the smallest preset (downloaded from Hugging Face, as users get
// it) and the model answers a human move with a legal move. `--shell-only` skips the game.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const copy = JSON.parse(readFileSync(path.join(ROOT, 'src/copy.json'), 'utf8')) as { app: { name: string } };
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'scripts/model_manifest.json'), 'utf8')) as { models: { id: string; size: number }[] };
export const SMALLEST = [...manifest.models].sort((a, b) => a.size - b.size)[0].id;

export async function smoke(url: string, o: { game?: boolean; gameTimeoutMs?: number } = {}): Promise<string[]> {
  const base = url.endsWith('/') ? url : url + '/';
  const problems: string[] = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    // the shim's one reload aborts requests still in flight; that is expected, not a failure
    page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`); });
    const res = await page.goto(base, { waitUntil: 'networkidle' });
    if (!res || !res.ok()) problems.push(`app shell: HTTP ${res?.status()}`);
    const brand = await page.locator('header .brand').first().textContent({ timeout: 10000 }).catch(() => null);
    if (brand?.trim() !== copy.app.name) problems.push(`app name: expected "${copy.app.name}", got ${JSON.stringify(brand)}`);
    // A static host may answer an unknown path with 404 or with an SPA fallback to the shell;
    // either is fine as long as the test-only arena entry itself is not served.
    const arena = await page.request.get(base + 'arena.html');
    if (arena.ok() && /arena|__pawnstorm/i.test(await arena.text())) problems.push(`test hook entry arena.html is served (HTTP ${arena.status()}); it must be absent from the production build`);
    if (o.game === false) return problems;
    // isolation: the service worker reloads the page once and from then on it is isolated
    const isolated = await waitFor(() => page.evaluate(() => crossOriginIsolated).catch(() => false), 30_000);
    if (!isolated) problems.push('the page is not cross-origin isolated 30 s after load (service-worker shim)');
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope ?? null).catch(() => null);
    if (scope !== base) problems.push(`service worker scope: expected ${base}, got ${scope}`);
    // deep link: a game against the smallest preset, one human move and a legal reply
    await page.goto(`${base}#/play?opponent=preset:${SMALLEST}`);
    const t = o.gameTimeoutMs ?? 10 * 60_000;
    try {
      await page.locator('[data-testid=status][data-turn=human]').waitFor({ timeout: t });
      await page.locator('[data-square=e2]').click();
      await page.locator('[data-square=e4]').click();
      await page.locator('[data-testid=board][data-plies="2"]').waitFor({ timeout: 120_000 });
      await page.locator('[data-testid=status][data-turn=human]').waitFor({ timeout: 30_000 });
      const threads = await page.locator('[data-testid=threads]').getAttribute('data-threads');
      if (isolated && Number(threads) < 2) problems.push(`isolated but the model runs on ${threads} thread(s)`);
    } catch (e) {
      const status = await page.locator('[data-testid=status]').textContent().catch(() => '');
      const notice = await page.locator('[data-testid=notice]').textContent().catch(() => '');
      problems.push(`game against ${SMALLEST}: ${(e as Error).message.split('\n')[0]} (status "${status}", notice "${notice}")`);
    }
  } finally {
    await browser.close();
  }
  return problems;
}

async function waitFor(f: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await f()) return true; await new Promise((r) => setTimeout(r, 500)); }
  return false;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const url = process.argv[2];
  if (!url) { console.error('usage: npm run smoke:pages -- <url>'); process.exit(2); }
  smoke(url, { game: !process.argv.includes('--shell-only') }).then((p) => {
    if (p.length) { console.error(`smoke:pages FAILED for ${url}\n  ${p.join('\n  ')}`); process.exit(1); }
    console.log(`smoke:pages OK: ${url}`);
  }).catch((e) => { console.error(e); process.exit(1); });
}
