// What the measurements found, told to the player: general chat SLMs play weak chess and often answer
// with illegal moves, so the app labels them "Experimental" wherever you pick one (Models, Arena);
// the chess-trained model is labelled as the one that plays chess. Numbers: docs/KNOWN_LIMITS.md.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { startServer } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

const profiles = (JSON.parse(readFileSync('config/models.json', 'utf8')) as { profiles: { id: string; protocol?: string }[] }).profiles;
const chat = profiles.filter((p) => p.protocol !== 'chess-tokens').map((p) => p.id);
const chess = profiles.filter((p) => p.protocol === 'chess-tokens').map((p) => p.id);

test('A05 ship rule in the app: chat models are labelled Experimental on the Models screen, the chess-trained model is not', async () => {
  expect(chat.length).toBeGreaterThan(0);
  expect(chess.length).toBeGreaterThan(0);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/models`);
  const list = page.getByTestId('bundled-models');
  for (const id of chat) await expect(list.locator(`li[data-model-id="${id}"] [data-testid=badge]`), id).toHaveText('Experimental');
  for (const id of chess) await expect(list.locator(`li[data-model-id="${id}"] [data-testid=badge]`), id).toHaveText('Plays chess');
  await expect(page.getByTestId('model-note')).toContainText(/illegal/i);
  await page.close();
});

test('A05 ship rule in the app: the Arena marks chat models as experimental and says why', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/arena`);
  for (const id of chat) await expect(page.locator(`label[for="p-preset:${id}"]`), id).toContainText('Experimental');
  for (const id of chess) await expect(page.locator(`label[for="p-preset:${id}"]`), id).not.toContainText('Experimental');
  await expect(page.getByTestId('arena-model-note')).toContainText(/illegal/i);
  await page.close();
});
