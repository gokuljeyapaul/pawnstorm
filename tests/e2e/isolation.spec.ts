// A30 — threads without server headers: from a static server that sends no COOP/COEP, the
// service-worker shim makes the page cross-origin isolated after its first load and the model runs
// multi-threaded; without the shim the app runs single-threaded, says so, and still plays legally.
// A33 (local half) — the Pages build served under /pawnstorm/ with no special headers.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { startServer, openApp, tapMove, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser;
test.beforeAll(async () => { browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); });
test.describe.configure({ timeout: 5 * 60_000 });

async function playOneMove(page: import('@playwright/test').Page) {
  await expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 120_000 });
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBe(2);
}

test('A30 headerless static server: isolated after the first load via the service worker; the model runs multi-threaded', async () => {
  const server: Served = await startServer({ headers: 'none' });
  try {
    const { page } = await openApp(browser, `${server.url}#/play?opponent=preset:${DEFAULT_MODEL}`);
    await expect.poll(() => page.evaluate(() => crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true); // the one-time reload may land mid-check
    await playOneMove(page);
    await expect(page.getByTestId('threads')).toHaveAttribute('data-threads', /^([2-9]|\d\d+)$/);
  } finally { await server.close(); }
});

test('A30 shim disabled: single-threaded, says so, still plays a legal move', async () => {
  const server: Served = await startServer({ headers: 'none' });
  try {
    const { page } = await openApp(browser, `${server.url}?nosw=1#/play?opponent=preset:${DEFAULT_MODEL}`);
    await playOneMove(page);
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
    await expect(page.getByTestId('threads')).toHaveAttribute('data-threads', '1');
    await expect(page.getByTestId('threads')).toContainText(/one core/i);
  } finally { await server.close(); }
});

test('A33 Pages build under /pawnstorm/ with no special headers: shell, service worker scope, deep link, isolation, a legal move', async () => {
  const out = 'dist-pages-test';
  if (!existsSync(`${out}/index.html`)) execFileSync('npx', ['vite', 'build', '--mode', 'pages', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' });
  const server: Served = await startServer({ root: out, headers: 'none', base: '/pawnstorm/' });
  try {
    const { page } = await openApp(browser, `${server.url}#/play?opponent=preset:${DEFAULT_MODEL}`);
    const bad: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) bad.push(`${r.status()} ${r.url()}`); });
    await expect.poll(() => page.evaluate(() => crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true); // the one-time reload may land mid-check
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope);
    expect(scope).toBe(server.url);
    await playOneMove(page);
    expect(bad).toEqual([]);
  } finally { await server.close(); }
});
