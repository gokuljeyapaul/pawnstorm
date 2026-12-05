// A17 — guided mode (#/coach): you play a real opponent SLM while a real coach SLM gives level 1–3 hints
// and flags blunders; every hint is checked against the board before it is shown, and a hint
// never reveals more than the level asked for.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { Board } from '../../src/game/rules';
import { startServer, openApp, tapMove, fen, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 10 * 60_000 });

const COACH = 'smollm2-360m';
const MOVE_TOKEN = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?/;
const guidedUrl = (q: string) => `${server.url}#/coach?opponent=preset:${DEFAULT_MODEL}${q}`;
const waitHumanTurn = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 240_000 });

async function askHint(page: Page, level: 1 | 2 | 3) {
  // one primary action, "Get a hint": each press on the same position goes one level deeper
  await page.getByRole('button', { name: 'Get a hint' }).click();
  const hint = page.getByTestId('hint');
  await expect(hint).toHaveAttribute('data-level', String(level), { timeout: 180_000 });
  await expect(hint).toHaveAttribute('data-source', /^(coach|fallback|rules)$/);
  const text = (await hint.getByTestId('hint-text').textContent()) ?? '';
  expect(text.trim().length).toBeGreaterThan(0);
  return { hint, text, source: await hint.getAttribute('data-source'), move: await hint.getAttribute('data-move') };
}

test('A17 guided: a real coach SLM gives level 1, 2 and 3 hints against a real opponent SLM, never revealing more than the level', async () => {
  const { page, errors } = await openApp(browser, guidedUrl(`&coach=preset:${COACH}&seed=7`));
  await waitHumanTurn(page);
  await expect(page.getByTestId('coach')).toContainText(/SmolLM2/i);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 180_000 }).toBe(2);
  await waitHumanTurn(page);
  const position = new Board((await fen(page))!);
  const legal = new Set(position.legal().map((m) => m.san));

  const h1 = await askHint(page, 1);
  expect(h1.move).toBeNull();
  expect(h1.text).not.toMatch(MOVE_TOKEN);
  const h2 = await askHint(page, 2);
  expect(h2.move).toBeNull();
  expect(h2.text).not.toMatch(MOVE_TOKEN);
  const h3 = await askHint(page, 3);
  expect(legal.has(h3.move!), `suggested ${h3.move}`).toBe(true);
  console.log(`[A17] hints: L1 (${h1.source}) ${h1.text} | L2 (${h2.source}) ${h2.text} | L3 (${h3.source}) ${h3.move}: ${h3.text}`);

  // following the level-3 hint plays that move
  await page.getByRole('button', { name: 'Play this move' }).click();
  await expect.poll(() => plies(page), { timeout: 180_000 }).toBe(4);
  await expect(page.getByTestId('move-list')).toContainText(h3.move!.replace(/[+#]$/, ''));
  expect(errors).toEqual([]);
});

test('A17 guided: a blunder is flagged after your move, naming the piece left hanging, and undo takes it back', async () => {
  // 1.e4 e5 played; Ba6 leaves the bishop to the b7 pawn and the b8 knight
  const { page, errors } = await openApp(browser, guidedUrl(`&coach=preset:${COACH}&moves=e2e4,e7e5&seed=3`));
  await waitHumanTurn(page);
  await tapMove(page, 'f1', 'a6');
  const flag = page.getByTestId('blunder');
  await expect(flag).toBeVisible({ timeout: 180_000 });
  await expect(flag).toHaveAttribute('data-source', /^(coach|fallback)$/);
  await expect(flag).toContainText('a6');
  await expect(flag).toContainText(/bishop/i);
  await waitHumanTurn(page);
  await page.getByRole('button', { name: 'Undo move' }).click();
  await expect.poll(() => plies(page)).toBe(0);
  await expect(flag).toBeHidden();
  expect(errors).toEqual([]);
});

test('A17 guided: with the rule-based coach, hints keep to their level and a sound move is not flagged', async () => {
  const { page } = await openApp(browser, guidedUrl('&coach=rules&seed=5'));
  await waitHumanTurn(page);
  await expect(page.getByTestId('coach')).toContainText(/rule/i);
  const h1 = await askHint(page, 1);
  expect(h1.source).toBe('rules');
  expect(h1.text).not.toMatch(MOVE_TOKEN);
  await askHint(page, 2);
  const h3 = await askHint(page, 3);
  expect(h3.source).toBe('rules');
  expect(new Board((await fen(page))!).legal().some((m) => m.san === h3.move)).toBe(true);
  await tapMove(page, 'd2', 'd4');
  await expect.poll(() => plies(page), { timeout: 180_000 }).toBe(2);
  await expect(page.getByTestId('blunder')).toBeHidden();
});

test('A17 negative: a coach model that does not load fails closed: a visible notice, and hints come from board rules', async () => {
  const { page, errors } = await openApp(browser, guidedUrl('&coach=user:not-a-model&seed=5'));
  await waitHumanTurn(page);
  await expect(page.getByTestId('notice')).toContainText(/coach model didn't load/i);
  await expect(page.getByTestId('coach')).toContainText(/board rules/i);
  const h1 = await askHint(page, 1);
  expect(h1.source).toBe('rules');
  expect(errors).toEqual([]);
});
