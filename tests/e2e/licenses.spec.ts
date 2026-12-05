// A27 in the app: every bundled model shows its license (with the notices its license asks for)
// under "How this works" on the models screen, and adding your own model says its license is yours to check.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { startServer, openAddModel, openDetails } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

const models = (JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; license: string }[] }).models;

test('A27 each bundled model shows its license, and Llama shows "Built with Llama"', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${server.url}#/models`);
  await openDetails(page, 'model-files');
  const files = page.getByTestId('model-files');
  for (const m of models) await expect(files.locator(`[data-model-id="${m.id}"]`), m.id).toContainText(m.license);
  await expect(files.locator('[data-model-id="llama3.2-1b"]')).toContainText('Built with Llama');
  await page.close();
});

test('A27 adding your own model says its license is yours to check', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/models`);
  await openAddModel(page);
  await expect(page.getByTestId('own-license')).toBeVisible();
  await expect(page.getByTestId('own-license')).toContainText(/license/i);
  await page.close();
});
