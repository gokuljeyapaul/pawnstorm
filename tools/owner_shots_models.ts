// Owner-visual screenshots for O03: "Add model" from each source (Hugging Face link, file on this
// device, local model server), the refused-endpoint message, and the list with the user's models,
// at phone (390×844) and desktop (1280×800) size, light and dark. Real files and a real local
// model server (tools/oai_server.ts). npx tsx tools/owner_shots_models.ts [out-dir]
import { chromium, type BrowserContext } from 'playwright';
import { mkdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import path from 'node:path';
import { startServer } from '../tests/e2e/ui';
import { startOaiServer } from './oai_server';

const out = process.argv[2] ?? 'docs/evidence/S2/owner';
mkdirSync(out, { recursive: true });
const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; file: string }[] };
const SMOL = path.join('.cache/models', manifest.models.find((m) => m.id === 'smollm2-360m')!.file);
const LINK = `https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF/resolve/main/${path.basename(SMOL)}`;

async function routeHf(ctx: BrowserContext) {
  await ctx.route('https://huggingface.co/**', async (route) => {
    if (route.request().url() !== LINK) return route.fulfill({ status: 404, body: 'not found' });
    const total = statSync(SMOL).size;
    const r = route.request().headers()['range']?.match(/bytes=(\d+)-(\d*)/);
    const start = r ? Number(r[1]) : 0;
    const end = Math.min(r && r[2] ? Number(r[2]) : total - 1, total - 1);
    const body = Buffer.alloc(end - start + 1);
    const fd = openSync(SMOL, 'r'); try { readSync(fd, body, 0, body.length, start); } finally { closeSync(fd); }
    return route.fulfill({ status: 206, body, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `bytes ${start}-${end}/${total}` } });
  });
}

const site = await startServer();
const oai = await startOaiServer({ preset: 'smollm2-360m' });
const browser = await chromium.launch();
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
try {
  for (const [name, viewport] of Object.entries(sizes)) {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
      ctx.setDefaultTimeout(180_000);
      await routeHf(ctx);
      const page = await ctx.newPage();
      const shot = (what: string) => page.screenshot({ path: path.join(out, `${what}-${name}-${scheme}.png`), fullPage: true });
      await page.goto(`${site.url}#/models`);
      await page.getByRole('heading', { level: 1 }).waitFor();
      if (scheme === 'light') await shot('models-empty');
      await page.getByLabel('Hugging Face link').fill(LINK);
      await page.getByRole('button', { name: 'Check link' }).click();
      await page.getByTestId('review').waitFor();
      if (scheme === 'light') await shot('add-hf-review');
      await page.getByRole('button', { name: 'Save model' }).click();
      await page.getByTestId('saved').filter({ hasText: 'Saved' }).waitFor();
      await page.getByLabel('Model file on this device').setInputFiles(SMOL);
      await page.getByTestId('review').waitFor();
      await page.getByLabel('Name').fill('SmolLM2 from my laptop');
      if (scheme === 'light') await shot('add-file-review');
      await page.getByRole('button', { name: 'Save model' }).click();
      await page.getByTestId('saved').filter({ hasText: 'Saved' }).waitFor();
      await page.getByLabel('Model server address').fill('https://api.openai.com/v1');
      await page.getByRole('button', { name: 'Connect' }).click();
      await page.getByTestId('add-error').filter({ hasText: 'pawnstorm only talks' }).waitFor();
      await shot('refused-endpoint');
      await page.getByLabel('Model server address').fill(oai.url);
      await page.getByRole('button', { name: 'Connect' }).click();
      await page.getByTestId('review').waitFor();
      await page.getByLabel('Name').fill('My llama server');
      if (scheme === 'light') await shot('add-server-review');
      await page.getByRole('button', { name: 'Save model' }).click();
      await page.getByTestId('saved').filter({ hasText: 'Saved' }).waitFor();
      await page.getByTestId('model-list').locator('li', { hasText: 'My llama server' }).waitFor();
      await shot('models-list');
      await ctx.close();
      console.log(`${name} ${scheme}: done`);
    }
  }
} finally {
  await browser.close();
  await oai.close();
  await site.close();
}
