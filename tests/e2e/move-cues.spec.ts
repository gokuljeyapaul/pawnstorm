// Move cues on the board, the same for every player (you, a model, a ladder bot):
// tapping or starting to drag one of your pieces marks every square it can go to (a dot, or a ring
// on a capture); the last move is shaded on both its squares and the piece slides there; a
// computer reply waits a moment, so a fast model's move does not land the instant yours does.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { chromium } from 'playwright';
import { startServer, square, tapMove } from './ui';
import type { Served } from '../../tools/harness';

let browser: Browser; let server: Served;
test.beforeAll(async () => { server = await startServer({ root: 'dist', headers: 'none' }); browser = await chromium.launch(); });
test.afterAll(async () => { await browser?.close(); await server?.close(); });

const plies = async (page: Page) => Number(await page.getByTestId('board').getAttribute('data-plies'));
const human = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-turn', 'human', { timeout: 30_000 });
const targets = (page: Page) => page.locator('[data-square][data-target]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.square).sort());

for (const [mode, route] of [['play', '#/play?opponent=ladder:L0&seed=7'], ['guided (coach)', '#/coach?opponent=ladder:L0&coach=rules&seed=7']] as const) {
  test(`A10 move cues in ${mode}: tapping a piece marks the squares it can go to, and only those`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(server.url + route);
    await human(page);
    expect(await targets(page), 'nothing marked before a tap').toEqual([]);
    await square(page, 'e2').click();
    expect(await targets(page)).toEqual(['e3', 'e4']);
    await square(page, 'g1').click();
    expect(await targets(page), 'tapping another piece moves the marks').toEqual(['f3', 'h3']);
    await square(page, 'g1').click();
    expect(await targets(page), 'tapping the piece again clears them').toEqual([]);
    // the dot is drawn, not just flagged
    await square(page, 'b1').click();
    const dot = await square(page, 'c3').evaluate((e) => getComputedStyle(e, '::after').backgroundColor);
    const plain = await square(page, 'c4').evaluate((e) => getComputedStyle(e, '::after').backgroundColor);
    expect(dot).not.toBe(plain);
    await square(page, 'c3').click();
    await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(1);
    expect(await targets(page), 'marks go away once the move is made').toEqual([]);
    await page.close();
  });
}

test('A10 move cues: starting to drag a piece marks its squares too, and a capture square is marked as a capture', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  // white to move; the e4 pawn can capture on d5 or push to e5
  await page.goto(`${server.url}#/play?opponent=ladder:L0&seed=7&fen=${encodeURIComponent('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')}`);
  await human(page);
  const b = (await square(page, 'e4').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  expect(await targets(page)).toEqual(['d5', 'e5']);
  await expect(square(page, 'd5')).toHaveAttribute('data-target', 'capture');
  await expect(square(page, 'e5')).toHaveAttribute('data-target', 'move');
  await page.mouse.up();
  await page.close();
});

test('A10 last move: both squares are shaded for every player, and the shading follows each new move', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/play?opponent=ladder:L0&seed=7`);
  await human(page);
  const shade = (sq: string) => square(page, sq).evaluate((e) => getComputedStyle(e).boxShadow);
  const plain = await shade('a3');
  await tapMove(page, 'e2', 'e4');
  await expect(square(page, 'e2')).toHaveAttribute('data-last', 'from');
  await expect(square(page, 'e4')).toHaveAttribute('data-last', 'to');
  expect(await shade('e2'), 'from-square is shaded').not.toBe(plain);
  expect(await shade('e4'), 'to-square is shaded').not.toBe(plain);
  expect(await shade('e4'), 'the landing square is shaded more strongly than the square it left').not.toBe(await shade('e2'));
  await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(2);
  // the bot's reply now carries the marks, and the human's move no longer does
  await expect(page.locator('[data-last=from]')).toHaveCount(1);
  await expect(page.locator('[data-last=to]')).toHaveCount(1);
  await expect(square(page, 'e4')).not.toHaveAttribute('data-last', /.+/);
  const to = await page.locator('[data-last=to]').getAttribute('data-square');
  expect(to![1], 'black replied on its own half').toMatch(/[4-6]/);
  await page.close();
});

test('A10 last move in watch: model and bot moves are shaded the same way', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${server.url}#/watch?white=ladder:L0&black=ladder:L1&speed=slow`);
  await page.getByRole('button', { name: 'Start match' }).click();
  await expect.poll(() => plies(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('[data-last=from]')).toHaveCount(1);
  await expect(page.locator('[data-last=to]')).toHaveCount(1);
  await page.close();
});

test('A10 slide: the moved piece glides to its square, and does not when the device asks for reduced motion', async () => {
  for (const reduced of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage();
    await page.goto(`${server.url}#/play?opponent=ladder:L0&seed=7`);
    await human(page);
    await page.evaluate(() => {
      (window as unknown as { slides: string[] }).slides = [];
      const board = document.querySelector('[data-testid=board]')!;
      new MutationObserver(() => {
        for (const a of document.getAnimations()) {
          const fx = a.effect as KeyframeEffect | null;
          if (!fx?.getKeyframes().some((k) => 'transform' in k)) continue; // a slide moves the piece, a colour fade is not one
          const t = fx.target as HTMLElement | null;
          if (!t || t.dataset.square) continue; // the piece inside the square slides; a pressed square only scales
          const sq = t?.closest<HTMLElement>('[data-square]')?.dataset.square;
          if (sq) (window as unknown as { slides: string[] }).slides.push(sq);
        }
      }).observe(board, { subtree: true, childList: true, attributes: true });
    });
    await tapMove(page, 'g1', 'f3');
    await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(2);
    const slides = await page.evaluate(() => (window as unknown as { slides: string[] }).slides);
    if (reduced) expect(slides, 'no slide with reduced motion').toEqual([]);
    else expect(slides, 'the knight slid onto f3').toContain('f3');
    await ctx.close();
  }
});

test('A10 pacing: a computer reply waits a moment after your move, even when the opponent answers instantly', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${server.url}#/play?opponent=ladder:L0&seed=7`);
  await human(page);
  await page.evaluate(() => {
    const w = window as unknown as { times: Record<string, number> };
    w.times = {};
    const board = document.querySelector<HTMLElement>('[data-testid=board]')!;
    new MutationObserver(() => { const n = board.dataset.plies!; w.times[n] ??= performance.now(); }).observe(board, { attributes: true, attributeFilter: ['data-plies'] });
  });
  await tapMove(page, 'e2', 'e4');
  await expect.poll(() => plies(page)).toBeGreaterThanOrEqual(2);
  const times = await page.evaluate(() => (window as unknown as { times: Record<string, number> }).times);
  expect(times['2'] - times['1'], 'ms between your move and the reply').toBeGreaterThanOrEqual(500);
  await page.close();
});
