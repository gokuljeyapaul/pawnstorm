// A28: record the demo video of the finished app. Uses the production build (dist/) on a plain static
// server and real pinned models in real Chromium. Model downloads are answered from the
// sha256-verified local cache, the same bytes the app would fetch from Hugging Face, and the app checks
// them again. Nothing is sped up or staged: each chapter is the real UI doing its job.
//
//   npm run build && npx tsx tools/record_demo.ts
//
// Writes docs/demo/pawnstorm-demo.mp4 (H.264, 1280x720) and docs/demo/manifest.json.
import { chromium, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from './harness';
import { routeModels, tapMove, plies, DEFAULT_MODEL, openAddModel } from '../tests/e2e/ui';

const OUT = 'docs/demo/pawnstorm-demo.mp4';
const SIZE = { width: 1280, height: 720 };
const P = `preset:${DEFAULT_MODEL}`;
const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; name: string; file: string; sha256: string; repo: string; revision: string }[] };
const own = manifest.models.find((m) => m.id === 'smollm2-360m')!;

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
const humanTurn = (page: Page) => page.getByTestId('status').and(page.locator('[data-turn=human]')).waitFor({ timeout: 240_000 });

async function main() {
  const server = await serve({ root: 'dist', headers: 'none' });
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'pawnstorm-demo-'));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: tmp, size: SIZE }, colorScheme: 'light' });
  await routeModels(ctx);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const chapters: { part: string; start: number; shows: string }[] = [];
  const chapter = (part: string, shows: string) => { chapters.push({ part, start: Math.round((Date.now() - t0) / 100) / 10, shows }); console.log(`[${chapters.at(-1)!.start}s] ${part}`); };

  // first visit: the app reloads itself once to become cross-origin isolated (service-worker shim)
  await page.goto(server.url);
  await page.locator('h1').waitFor();
  await pause(page, 2500);

  chapter('watch', 'Two copies of the default model (LFM2.5-230M-Chess) play each other on the CPU, in the browser.');
  await page.getByRole('link', { name: 'Watch a match' }).click();
  await page.getByRole('button', { name: 'Start match' }).click({ timeout: 180_000 });
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=board]')?.getAttribute('data-plies')) >= 14, null, { timeout: 300_000 });
  await page.getByRole('button', { name: 'Pause match' }).click();
  await pause(page, 1500);

  chapter('play', 'You play White against the default model, tapping one square, then another.');
  await page.goto(`${server.url}#/`);
  await pause(page, 800);
  await page.getByRole('link', { name: 'Play' }).first().click();
  await humanTurn(page);
  await pause(page, 800);
  for (const [from, to] of [['e2', 'e4'], ['g1', 'f3'], ['f1', 'c4']]) {
    const n = await plies(page);
    await tapMove(page, from, to);
    await page.waitForFunction((k) => Number(document.querySelector('[data-testid=board]')?.getAttribute('data-plies')) >= k + 2 || document.querySelector('[data-testid=status]')?.getAttribute('data-turn') === 'over', n, { timeout: 240_000 });
    await humanTurn(page).catch(() => undefined);
    await pause(page, 900);
  }

  chapter('guided', 'Get coached: each press of "Get a hint" goes one level deeper, and every hint is checked against the board.');
  await page.goto(`${server.url}#/`);
  await pause(page, 600);
  await page.getByRole('link', { name: 'Get coached' }).click();
  await humanTurn(page);
  await tapMove(page, 'd2', 'd4');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=board]')?.getAttribute('data-plies')) >= 2, null, { timeout: 240_000 });
  await humanTurn(page);
  for (let level = 1; level <= 3; level++) {
    await page.getByRole('button', { name: 'Get a hint' }).click();
    await page.getByTestId('hint-text').filter({ hasText: /\S/ }).waitFor({ timeout: 120_000 });
    await page.waitForFunction(() => !(document.querySelector('[data-testid=hint-text]')?.closest('.coach-panel')?.querySelector('button.primary') as HTMLButtonElement | null)?.disabled, null, { timeout: 120_000 });
    await pause(page, 2200);
  }
  await page.getByRole('button', { name: 'Play this move' }).click();
  await pause(page, 2500);

  chapter('plug in a model', `Plug in a model: a GGUF file from this device (${own.name}) is read, checked and saved, labelled unverified.`);
  await page.goto(`${server.url}#/models`);
  await pause(page, 1200);
  await openAddModel(page);
  await pause(page, 1200);
  await page.getByLabel('Model file on this device').setInputFiles(path.join('.cache/models', own.file));
  await page.getByTestId('review').waitFor({ timeout: 180_000 });
  await pause(page, 1800);
  await page.getByLabel('Name').fill('My SmolLM2');
  await pause(page, 600);
  await page.getByRole('button', { name: 'Save model' }).click();
  await page.getByTestId('model-list').locator('li', { hasText: 'My SmolLM2' }).waitFor();
  await page.getByTestId('model-list').locator('li', { hasText: 'My SmolLM2' }).scrollIntoViewIfNeeded();
  await pause(page, 2500);

  chapter('tournament', 'A small round-robin: the default model against two ladder bots, every game recorded with its model files and seed.');
  await page.goto(`${server.url}#/arena`);
  await pause(page, 1000);
  for (const box of await page.locator('input[name=player]').all()) await box.uncheck();
  for (const p of ['ladder:L0', 'ladder:L1', P]) { await page.locator(`input[name=player][value="${p}"]`).check(); await pause(page, 300); }
  await page.locator('#max-plies').fill('60');
  await pause(page, 800);
  await page.getByTestId('arena-start').click();
  await page.getByTestId('arena-status').and(page.locator('[data-state=done]')).waitFor({ timeout: 600_000 });
  await pause(page, 2500);

  chapter('leaderboard', 'The leaderboard: points, illegal-move rates and ladder-anchored ratings with 95% ranges, plus how they are worked out.');
  await page.goto(`${server.url}#/leaderboard`);
  await pause(page, 2500);
  const how = page.locator('details[data-how]').first();
  await how.scrollIntoViewIfNeeded();
  await how.locator('summary').click();
  await pause(page, 3000);
  await page.mouse.wheel(0, 600);
  await pause(page, 2500);

  const video = page.video()!;
  await ctx.close();
  const webm = await video.path();
  await browser.close();
  await server.close();

  // H.264 for phones; CRF chosen so the file stays well under 15 MB
  mkdirSync(path.dirname(OUT), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-vf', `scale=${SIZE.width}:${SIZE.height}`, '-r', '25', '-an', '-movflags', '+faststart', OUT]);
  const buf = readFileSync(OUT);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT]).toString().trim());
  const used = [DEFAULT_MODEL, own.id].map((id) => { const m = manifest.models.find((x) => x.id === id)!; return { id, name: m.name, repo: m.repo, revision: m.revision, file: m.file, sha256: m.sha256 }; });
  const chromiumVersion = browser.version();
  writeFileSync('docs/demo/manifest.json', JSON.stringify({
    file: OUT, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length, width: SIZE.width, height: SIZE.height,
    seconds: Math.round(seconds * 10) / 10, codec: 'H.264 (libx264, CRF 30), 25 fps, no audio',
    sped_up: false, edited: 'none: one continuous take, converted from the browser recording',
    recorded_on: new Date().toISOString().slice(0, 10),
    recorded_with: {
      build: 'dist (production build)', server: 'plain static server, no special headers (service-worker isolation shim)',
      browser: `Chromium ${chromiumVersion} (headless, Playwright)`, script: 'tools/record_demo.ts',
      host: `${os.cpus().length} x ${os.cpus()[0]?.model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM, CPU only`,
      model_downloads: 'answered from the sha256-verified local cache (.cache/models), the same bytes as Hugging Face; the app checks the sha256 again',
    },
    models: used, chapters,
  }, null, 1) + '\n');
  for (const f of readdirSync(tmp)) statSync(path.join(tmp, f));
  console.log(`${OUT}: ${(buf.length / 2 ** 20).toFixed(2)} MB, ${seconds.toFixed(1)} s, ${chapters.length} chapters`);
}

main().catch((e) => { console.error(e); process.exit(1); });
