// A12 — add a model from a Hugging Face GGUF link and from a local file; A14 — a local
// OpenAI-compatible server plays through the endpoint adapter. Real pinned GGUF files (served from
// the sha256-verified cache as if from Hugging Face or picked from disk) run through the real
// runtime in Chromium; the model server is tools/oai_server.ts running a real model on loopback.
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { readFileSync, statSync, openSync, readSync, closeSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startServer, tapMove, plies, openAddModel } from './ui';
import { startOaiServer, type OaiServer } from '../../tools/oai_server';
import type { Served } from '../../tools/harness';

const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; file: string; sha256: string }[] };
const SMOL = manifest.models.find((m) => m.id === 'smollm2-360m')!;
const SMOL_PATH = path.join('.cache/models', SMOL.file);
const LINK = `https://huggingface.co/someone/SmolLM2-test/resolve/main/${SMOL.file}`;
const HUGE = 'https://huggingface.co/someone/huge/resolve/main/huge-Q4_0.gguf';
const HTML = 'https://huggingface.co/someone/oops/resolve/main/model.gguf';
const LOCAL_ONLY = 'pawnstorm only talks to models on your own machine or network.';

let browser: Browser; let site: Served;
test.beforeAll(async () => { site = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await site?.close(); });

/** Hugging Face as the app sees it: Range requests, Content-Range with the total size, CORS. */
async function routeHf(ctx: BrowserContext, served: Map<string, number>) {
  await ctx.route('https://huggingface.co/**', async (route) => {
    const url = route.request().url();
    const r = route.request().headers()['range']?.match(/bytes=(\d+)-(\d*)/);
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range, accept-ranges', 'cross-origin-resource-policy': 'cross-origin' };
    const count = (n: number) => served.set(url, (served.get(url) ?? 0) + n);
    if (url === HTML) { count(60); return route.fulfill({ status: 200, body: '<!doctype html><title>Not found</title>', headers: { ...cors, 'content-type': 'text/html' } }); }
    const total = url === HUGE ? 5 * 1024 ** 3 : url === LINK ? statSync(SMOL_PATH).size : -1;
    if (total < 0) return route.fulfill({ status: 404, body: 'not found', headers: cors });
    const start = r ? Number(r[1]) : 0;
    const end = Math.min(r && r[2] ? Number(r[2]) : total - 1, total - 1);
    const body = Buffer.alloc(end - start + 1);
    if (url === LINK) { const fd = openSync(SMOL_PATH, 'r'); try { readSync(fd, body, 0, body.length, start); } finally { closeSync(fd); } } else body.write('GGUF');
    count(body.length);
    return route.fulfill({ status: r ? 206 : 200, body, headers: { ...cors, 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', ...(r ? { 'content-range': `bytes ${start}-${end}/${total}` } : {}) } });
  });
}

async function modelsPage() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  ctx.setDefaultTimeout(60_000); // a missing control fails within a minute, not at the 40-minute test cap
  const served = new Map<string, number>();
  await routeHf(ctx, served);
  const page = await ctx.newPage();
  await page.goto(`${site.url}#/models`);
  await openAddModel(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return { ctx, page, served };
}
const review = (page: Page) => page.getByTestId('review');
const addError = (page: Page) => page.getByTestId('add-error');
const item = (page: Page, name: string) => page.getByTestId('model-list').locator('li', { hasText: name });

async function pgnOf(page: Page): Promise<string> {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save PGN' }).click()]);
  return readFileSync((await dl.path())!, 'utf8');
}

async function playOneReply(page: Page) {
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 180_000 });
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 180_000 }).toBeGreaterThanOrEqual(2);
}

test('A12 add from a Hugging Face link: sha256 shown, template and context read from the file and overridable, unverified, plays in every seat', async () => {
  const { ctx, page } = await modelsPage();
  await page.getByLabel('Hugging Face link').fill(LINK);
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(review(page)).toBeVisible({ timeout: 180_000 });
  await expect(review(page).getByTestId('sha256')).toHaveText(SMOL.sha256);
  await expect(review(page).getByTestId('trained-context')).toContainText('8192');
  await expect(page.getByLabel('Chat template')).toHaveValue(/<\|im_start\|>/);
  await expect(page.getByLabel('Context length')).toHaveValue('2048');
  await page.getByLabel('Context length').fill('1024'); // override
  await page.getByLabel('Name').fill('SmolLM2 from a link');
  await page.getByRole('button', { name: 'Save model' }).click();
  const li = item(page, 'SmolLM2 from a link');
  await expect(li).toBeVisible();
  await expect(li.getByTestId('badge')).toHaveText(/unverified/i);

  // black seat in play
  await li.getByRole('link', { name: 'Play' }).click();
  await playOneReply(page);
  const pgn = await pgnOf(page);
  expect(pgn).toMatch(/\[BlackVerified "false"\]/);
  expect(pgn).toMatch(/\[BlackNCtx "1024"\]/);
  expect(pgn).toMatch(new RegExp(`\\[BlackSha256 "${SMOL.sha256}"\\]`));

  // both seats in watch (the same model, loaded once)
  await page.goto(`${site.url}#/models`);
  await openAddModel(page);
  await item(page, 'SmolLM2 from a link').getByRole('link', { name: 'Watch' }).click();
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 180_000 });
  await expect.poll(() => plies(page), { timeout: 240_000 }).toBeGreaterThanOrEqual(2);
  const sides = await page.getByTestId('move-list').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-side')));
  expect(sides.slice(0, 2)).toEqual(['w', 'b']);
  await ctx.close();
});

test('A12 refusals from a link: a public non-Hugging-Face URL, a page that is not GGUF, and a model over the size limit (refused before downloading it)', async () => {
  const { ctx, page, served } = await modelsPage();
  let elsewhere = 0;
  await ctx.route('https://example.com/**', (r) => { elsewhere++; return r.abort(); });
  await page.getByLabel('Hugging Face link').fill('https://example.com/model.gguf');
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(addError(page)).toContainText(/Hugging Face/);
  expect(elsewhere).toBe(0);

  await page.getByLabel('Hugging Face link').fill(HTML);
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(addError(page)).toContainText(/isn't a GGUF model/, { timeout: 30_000 });

  await page.getByLabel('Hugging Face link').fill(HUGE);
  await page.getByRole('button', { name: 'Check link' }).click();
  await expect(addError(page)).toContainText(/too large/, { timeout: 30_000 });
  await expect(addError(page)).toContainText(/5(\.0)? GB/);
  expect(served.get(HUGE) ?? 0).toBeLessThanOrEqual(1024 * 1024);
  await expect(review(page)).toBeHidden();
  await ctx.close();
});

test('A12 add from a local file: sha256 shown, kept in this browser (still there after a reload), plays with no download', async () => {
  const { ctx, page, served } = await modelsPage();
  await page.getByLabel('Model file on this device').setInputFiles(SMOL_PATH);
  await expect(review(page)).toBeVisible({ timeout: 180_000 });
  await expect(review(page).getByTestId('sha256')).toHaveText(SMOL.sha256);
  await expect(page.getByLabel('Chat template')).toHaveValue(/<\|im_start\|>/);
  await page.getByLabel('Name').fill('SmolLM2 from disk');
  await page.getByRole('button', { name: 'Save model' }).click();
  await expect(item(page, 'SmolLM2 from disk').getByTestId('badge')).toHaveText(/unverified/i);
  await page.reload();
  const li = item(page, 'SmolLM2 from disk');
  await expect(li).toBeVisible({ timeout: 30_000 });
  await li.getByRole('link', { name: 'Play' }).click();
  await playOneReply(page);
  expect([...served.values()].reduce((a, b) => a + b, 0)).toBe(0);
  await ctx.close();
});

test('A12 move history in the prompt: offered when adding a model, kept with it, and recorded in the game', async () => {
  const { ctx, page } = await modelsPage();
  await page.getByLabel('Model file on this device').setInputFiles(SMOL_PATH);
  await expect(review(page)).toBeVisible({ timeout: 180_000 });
  const hist = page.getByLabel('Moves so far in the prompt');
  await expect(hist).toHaveValue('full');
  await hist.selectOption('none');
  await page.getByLabel('Name').fill('SmolLM2 board only');
  await page.getByRole('button', { name: 'Save model' }).click();
  const li = item(page, 'SmolLM2 board only');
  await expect(li).toBeVisible();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pawnstorm-user-models-v1') ?? '[]'));
  expect(stored.find((p: { name: string }) => p.name === 'SmolLM2 board only').promptHistory).toBe('none');
  await li.getByRole('link', { name: 'Play' }).click();
  await playOneReply(page);
  expect(await pgnOf(page)).toMatch(/\[BlackPromptHistory "none"\]/);
  await ctx.close();
});

test('A12 refusals from a local file: not a GGUF file, and a file cut short', async () => {
  const { ctx, page } = await modelsPage();
  await page.getByLabel('Model file on this device').setInputFiles({ name: 'notes.gguf', mimeType: 'application/octet-stream', buffer: Buffer.from('these are my notes, not a model') });
  await expect(addError(page)).toContainText(/isn't a GGUF model/, { timeout: 30_000 });
  await expect(review(page)).toBeHidden();
  const cut = path.join(mkdtempSync(path.join(tmpdir(), 'gguf-')), 'cut-short.gguf');
  const head = Buffer.alloc(60 * 1024 * 1024);
  const fd = openSync(SMOL_PATH, 'r'); readSync(fd, head, 0, head.length, 0); closeSync(fd);
  writeFileSync(cut, head);
  await page.getByLabel('Model file on this device').setInputFiles(cut);
  await expect(addError(page)).toContainText(/cut short/, { timeout: 60_000 });
  await expect(review(page)).toBeHidden();
  await ctx.close();
});

test.describe('A14 local model server', () => {
  let oai: OaiServer;
  test.beforeAll(async () => { oai = await startOaiServer({ preset: 'smollm2-360m' }); });
  test.afterAll(async () => { await oai?.close(); });

  test('A14 a local OpenAI-compatible server (real pinned GGUF) plays a game through the endpoint adapter; public addresses are refused before any request', async () => {
    const { ctx, page } = await modelsPage();
    let publicHits = 0;
    await ctx.route(/api\.openai\.com|my-pc\.lan/, (r) => { publicHits++; return r.abort(); });
    for (const bad of ['https://api.openai.com/v1', 'http://my-pc.lan:8080']) {
      await page.getByLabel('Model server address').fill(bad);
      await page.getByRole('button', { name: 'Connect' }).click();
      await expect(addError(page)).toContainText(LOCAL_ONLY);
    }
    expect(publicHits).toBe(0);

    await page.getByLabel('Model server address').fill(oai.url);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(review(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('Model on the server')).toHaveValue('smollm2-360m');
    await expect(review(page).getByTestId('unsupported')).toContainText(/constrained/i);
    await page.getByLabel('Name').fill('My local server');
    await page.getByRole('button', { name: 'Save model' }).click();
    const li = item(page, 'My local server');
    await expect(li.getByTestId('badge')).toHaveText(/unverified/i);
    await li.getByRole('link', { name: 'Play' }).click();
    const before = oai.chatRequests;
    await playOneReply(page);
    for (const [from, to] of [['g1', 'f3'], ['f1', 'c4']]) {
      const n = await plies(page);
      await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 180_000 });
      await tapMove(page, from, to);
      await expect.poll(() => plies(page), { timeout: 180_000 }).toBeGreaterThanOrEqual(n + 2);
    }
    expect(oai.chatRequests).toBeGreaterThan(before);
    const pgn = await pgnOf(page);
    expect(pgn).toMatch(/\[BlackRuntime "endpoint"\]/);
    expect(pgn).toMatch(/\[BlackVerified "false"\]/);
    expect(pgn).toContain(`${oai.url}/v1#smollm2-360m`);
    await ctx.close();
  });
});
