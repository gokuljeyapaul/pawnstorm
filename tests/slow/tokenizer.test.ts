// A07 (real tokenizer) — for every fixture position and each preset's real context length, the
// assembled prompt fits with the answer budget reserved, counted by the model's own tokenizer
// (wllama in real Chromium), and FEN + legal-move list are never cut.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { countPromptTokens, loadPreset, openArena, serve, type Served } from '../../tools/harness';
import { fitPrompt, type ChatMessage } from '../../src/players/prompt';
import { loadJson, positions } from '../unit/fixtures';

const profiles = loadJson<{ profiles: { id: string; contextLength: number; sampling: { max_tokens: number } }[] }>('config/models.json').profiles;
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
  it('has presets to check', () => { expect(profiles.length).toBeGreaterThanOrEqual(1); });
  for (const prof of profiles) {
    it(`${prof.id}: every fixture position fits n_ctx ${prof.contextLength} minus answer budget`, async () => {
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
    });
  }
});
