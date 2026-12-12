// Shared helpers for the browser UI tests: serve a build, open the app, and answer the app's
// Hugging Face model downloads (Range requests) from the local, sha256-verified cache
// (.cache/models) so the production download path runs unchanged without network access.
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { readFileSync, existsSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import path from 'node:path';
import { serve, type Served } from '../../tools/harness';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'scripts/model_manifest.json'), 'utf8')) as { models: { id: string; repo: string; revision: string; file: string }[] };

export const DEFAULT_MODEL = 'lfm2.5-230m-chess';

export async function startServer(o: { root?: string; headers?: 'coop-coep' | 'none'; base?: string } = {}): Promise<Served> {
  return serve({ root: o.root ?? 'dist-test', headers: o.headers ?? 'coop-coep', base: o.base });
}

/** Serve https://huggingface.co/<repo>/resolve/<rev>/<file> for pinned presets from .cache/models. */
export async function routeModels(ctx: BrowserContext | Page, counter?: Map<string, number>) {
  await ctx.route('https://huggingface.co/**', async (route) => {
    const url = new URL(route.request().url());
    const m = manifest.models.find((x) => url.pathname === `/${x.repo}/resolve/${x.revision}/${x.file}`);
    const file = m && path.join(ROOT, '.cache/models', m.file);
    if (!m || !file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not cached' });
    // answer Range requests as Hugging Face does; a whole 100+ MB body in one routed response is
    // more than the browser's DevTools protocol carries, so the app downloads in chunks
    const size = statSync(file).size;
    const r = route.request().headers()['range']?.match(/bytes=(\d+)-(\d*)/);
    const start = r ? Number(r[1]) : 0;
    const end = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (start === 0) counter?.set(m.id, (counter.get(m.id) ?? 0) + 1);
    const body = Buffer.alloc(end - start + 1);
    const fd = openSync(file, 'r');
    try { readSync(fd, body, 0, body.length, start); } finally { closeSync(fd); }
    return route.fulfill({ status: r ? 206 : 200, body, headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range, accept-ranges', 'cross-origin-resource-policy': 'cross-origin', 'accept-ranges': 'bytes', ...(r ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) } });
  });
}

export async function openApp(browser: Browser, url: string, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport });
  const counter = new Map<string, number>();
  await routeModels(context, counter);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return { context, page, counter, errors };
}

export const square = (page: Page, sq: string) => page.locator(`[data-square="${sq}"]`);
export async function tapMove(page: Page, from: string, to: string) {
  await square(page, from).click();
  await square(page, to).click();
}
export async function dragMove(page: Page, from: string, to: string) {
  const a = await square(page, from).boundingBox();
  const b = await square(page, to).boundingBox();
  if (!a || !b) throw new Error('square not visible');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2 + a.width / 2, (a.y + b.y) / 2 + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}
/** The position the app shows, as FEN (exposed on the board element for tests and screen readers). */
export const fen = (page: Page) => page.locator('[data-testid=board]').getAttribute('data-fen');
export const plies = async (page: Page) => Number(await page.locator('[data-testid=board]').getAttribute('data-plies'));

/** The models screen keeps its add form behind the "Add model" button (S6): open it. */
export async function openAddModel(page: Page) {
  const panel = page.locator('details.add-panel');
  if (!(await panel.evaluate((d) => (d as HTMLDetailsElement).open))) await panel.locator(':scope > summary').click();
}

/** Open a disclosure (details[data-testid=<id>]) if it is closed; clicking it again would close it. */
export async function openDetails(page: Page, testid: string) {
  const d = page.getByTestId(testid);
  if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open))) await d.locator('summary').first().click();
}

/** Arena: pick exactly these players. The player list folds after a run (A39), so open it first. */
export async function pickPlayers(page: Page, specs: string[]) {
  const panel = page.getByTestId('players-panel');
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  await expect(page.locator('label.chip').first()).toBeVisible();
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of specs) await page.locator(`input[name=player][value="${p}"]`).check();
}
