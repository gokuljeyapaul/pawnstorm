// A08 — play mode: a human (tap and drag) against the real default SLM in Chromium; illegal human
// moves are refused; undo, resign and draw offer work; every game ending is announced correctly.
import { test, expect, type Browser } from '@playwright/test';
import { chromium } from 'playwright';
import { Board } from '../../src/game/rules';
import { startServer, openApp, tapMove, dragMove, fen, plies, DEFAULT_MODEL } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer(); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });
test.describe.configure({ timeout: 5 * 60_000 });

const playUrl = (q = '') => `${server.url}#/play?opponent=preset:${DEFAULT_MODEL}${q}`;
const waitHumanTurn = (page: import('@playwright/test').Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 120_000 });

test('A08 play: tap and drag moves against the real default model; the model replies with legal moves', async () => {
  const { page, errors } = await openApp(browser, playUrl());
  await waitHumanTurn(page);
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBe(2);
  await waitHumanTurn(page);
  const afterModel = new Board((await fen(page))!);
  expect(afterModel.turn()).toBe('w');
  await dragMove(page, 'g1', 'f3');
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBe(4);
  await expect(page.getByTestId('move-list')).toContainText('e4');
  await expect(page.getByTestId('move-list')).toContainText('Nf3');
  expect(errors).toEqual([]);
});

test('A08 play: an illegal human move is refused and the board does not change', async () => {
  const { page } = await openApp(browser, playUrl());
  await waitHumanTurn(page);
  const before = await fen(page);
  await tapMove(page, 'e2', 'e5');
  await expect(page.getByTestId('notice')).toContainText(/illegal move/i);
  expect(await fen(page)).toBe(before);
  expect(await plies(page)).toBe(0);
});

test('A08 play: undo takes back your move and the reply; resign and draw offer end or answer correctly', async () => {
  const { page } = await openApp(browser, playUrl());
  await waitHumanTurn(page);
  await tapMove(page, 'd2', 'd4');
  await expect.poll(() => plies(page), { timeout: 120_000 }).toBe(2);
  await waitHumanTurn(page);
  await page.getByRole('button', { name: 'Undo move' }).click();
  await expect.poll(() => plies(page)).toBe(0);
  expect(await fen(page)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  await page.getByRole('button', { name: 'Offer draw' }).click();
  await expect(page.getByTestId('notice')).toContainText(/accept|decline/i);
  await page.getByRole('button', { name: 'Resign game' }).click();
  await expect(page.getByTestId('result')).toContainText(/resigned/i);
  await expect(page.getByTestId('result')).toHaveAttribute('data-result', '0-1');
});

const endings: [string, string, string, string, RegExp, string][] = [
  ['checkmate', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', '', 'a1 a8', /checkmate/i, '1-0'],
  ['stalemate', '7k/8/6K1/5Q2/8/8/8/8 w - - 0 1', '', 'f5 f7', /stalemate/i, '1/2-1/2'],
  ['insufficient material', '8/8/8/4k3/8/8/3pK3/8 w - - 0 1', '', 'e2 d2', /insufficient material/i, '1/2-1/2'],
  ['fifty-move rule', '8/8/8/4k3/8/8/4K3/7R w - - 99 80', '', 'h1 h2', /50-move/i, '1/2-1/2'],
  ['threefold repetition', '', '&human=b&moves=Nf3,Nf6,Ng1,Ng8,Nf3,Nf6,Ng1', 'f6 g8', /repetition/i, '1/2-1/2'],
];
for (const [name, start, extra, move, text, result] of endings) {
  test(`A08 play: ${name} is announced`, async () => {
    const q = (start ? `&fen=${encodeURIComponent(start)}` : '') + extra;
    const { page } = await openApp(browser, playUrl(q));
    await waitHumanTurn(page);
    const [from, to] = move.split(' ');
    await tapMove(page, from, to);
    await expect(page.getByTestId('result')).toContainText(text, { timeout: 30_000 });
    await expect(page.getByTestId('result')).toHaveAttribute('data-result', result);
  });
}
