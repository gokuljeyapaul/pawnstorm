// A07 (real tokenizer) — for every fixture position and each preset's real context length, the
// assembled prompt fits with the answer budget reserved, counted by the model's own tokenizer
// (wllama in real Chromium), and FEN + legal-move list are never cut.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { countPromptTokens, loadPreset, openArena, serve, templatedTokens, unloadPreset, type Served } from '../../tools/harness';
import { fitPrompt, type ChatMessage } from '../../src/players/prompt';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadJson, positions } from '../unit/fixtures';

const manifest = loadJson<{ models: { id: string; file: string; ci: boolean }[] }>('scripts/model_manifest.json').models;
// every preset whose pinned file is cached (all of them on the building host; the CI preset in CI, D1)
const cached = new Set(manifest.filter((m) => existsSync(path.join(ROOT, '.cache/models', m.file))).map((m) => m.id));
// chat presets only: chess-token presets read a fixed 80-token position, not a text prompt
const profiles = loadJson<{ profiles: { id: string; contextLength: number; protocol?: string; sampling: { max_tokens: number } }[] }>('config/models.json').profiles.filter((p) => cached.has(p.id) && p.protocol !== 'chess-tokens');
const live = positions.filter((p) => !p.outcome.over);
const longHistory = Array.from({ length: 160 }, (_, i) => ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6'][i % 8]);

let browser: Browser; let server: Served; let page: Page | null;
beforeAll(async () => {
  server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  browser = await chromium.launch();
  page = await openArena(browser, server.url);
});
afterAll(async () => { await browser?.close(); await server?.close(); });

describe('A07 prompt fits each preset context (real tokenizer)', () => {
  it('checks every cached preset, including the CI default', () => {
    expect(profiles.length).toBeGreaterThanOrEqual(1);
    for (const m of manifest.filter((x) => x.ci)) expect(cached.has(m.id), `${m.id} must be cached (bash scripts/setup.sh)`).toBe(true);
  });
  for (const prof of profiles) {
    it(`${prof.id}: every fixture position fits n_ctx ${prof.contextLength} minus answer budget`, async () => {
      // a fresh page per preset: model Blobs are released with the page (Chromium blob quota)
      await page?.close();
      page = await openArena(browser, server.url);
      expect(page).not.toBeNull();
      const info = await loadPreset(page!, prof.id);
      expect(info?.nCtx).toBe(prof.contextLength);
      const count = (ms: ChatMessage[]) => countPromptTokens(page!, prof.id, ms);
      for (const p of live) {
        const r = await fitPrompt({ fen: p.fen, history: longHistory, mode: 'listed', legalSan: p.legal_san }, prof.contextLength, prof.sampling.max_tokens, count);
        expect(r.fits, p.id).toBe(true);
        const real = await count(r.messages);
        expect(real + prof.sampling.max_tokens, p.id).toBeLessThanOrEqual(prof.contextLength);
        const t = r.messages.map((m) => m.content).join('\n');
        expect(t).toContain(p.fen);
        for (const s of p.legal_san) expect(t).toContain(s);
      }
      // the fast count (tokenizer on each message + calibrated template overhead) equals the
      // runtime's own templated prompt size on sampled prompts, so the fit is exact, not estimated
      for (const p of live.filter((_x, i) => i % 30 === 0)) {
        const r = await fitPrompt({ fen: p.fen, history: longHistory, mode: 'listed', legalSan: p.legal_san }, prof.contextLength, prof.sampling.max_tokens, count);
        expect(await templatedTokens(page!, prof.id, r.messages), `${p.id} exact count`).toBe(await count(r.messages));
      }
      await unloadPreset(page!, prof.id);
    });
  }
});
