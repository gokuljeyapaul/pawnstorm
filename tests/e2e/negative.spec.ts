// Fail closed (A08/A09 negative paths): a model download that does not match its pinned sha256 is
// refused with a visible message, never run, and never kept in the browser's cache.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { startServer, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; repo: string; revision: string; file: string }[] };
let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

test('A08 negative: a tampered model download is refused with the checksum message and is not cached', async () => {
  const m = manifest.models.find((x) => x.id === DEFAULT_MODEL)!;
  const size = statSync(path.join('.cache/models', m.file)).size;
  const ctx = await browser.newContext();
  await ctx.route('https://huggingface.co/**', async (route) => {
    const r = route.request().headers()['range']?.match(/bytes=(\d+)-(\d*)/);
    const start = r ? Number(r[1]) : 0;
    const end = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    // right size, wrong bytes
    return route.fulfill({ status: 206, body: Buffer.alloc(end - start + 1, 7), headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'content-range': `bytes ${start}-${end}/${size}` } });
  });
  const page = await ctx.newPage();
  await page.goto(`${server.url}#/play?opponent=preset:${DEFAULT_MODEL}`);
  await expect(page.getByTestId('notice')).toContainText(/checksum/i, { timeout: 120_000 });
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'error');
  await page.locator('[data-square=e2]').click();
  await page.locator('[data-square=e4]').click();
  expect(await page.locator('[data-testid=board]').getAttribute('data-plies')).toBe('0');
  const cached = await page.evaluate(async () => (await (await caches.open('pawnstorm-models-v1')).keys()).length);
  expect(cached).toBe(0);
  await ctx.close();
});

test('A08 negative: an unknown preset in the link fails closed with a message', async () => {
  const page = await browser.newPage();
  await page.goto(`${server.url}#/play?opponent=preset:no-such-model`);
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'error', { timeout: 30_000 });
  await expect(page.getByTestId('notice')).toContainText(/didn't load/i);
  await page.close();
});
