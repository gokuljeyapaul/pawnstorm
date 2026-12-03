// Dev probe: prompt-processing (pp) and chat time per GGUF file, headless Chromium.
//   npx tsx tools/probe_pp.ts <threads> <file.gguf> [...]
import { chromium } from 'playwright';
import { serve } from './harness';
import { buildMessages } from '../src/players/prompt';
import { Board } from '../src/game/rules';
const [threads, ...files] = process.argv.slice(2);
const s = await serve({ root: 'dist-test', headers: 'coop-coep' });
const browser = await chromium.launch();
const b = new Board('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
const ms = buildMessages({ fen: b.fen(), history: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], mode: 'listed', legalSan: b.legal().map((m) => m.san) });
for (const f of files) {
  const page = await browser.newPage();
  await page.goto(s.url + 'arena.html');
  await page.waitForFunction(() => document.body.dataset.ready === '1');
  const r = await page.evaluate(async ([file, msgs, th]) => {
    const w = (window as unknown as { __pawnstorm: Record<string, (...a: unknown[]) => Promise<unknown>> }).__pawnstorm;
    await w.loadFile('x', file, th);
    await w.timed('x', msgs); // warm
    return w.timed('x', msgs);
  }, [f, ms, Number(threads)] as const) as { promptTokens: number; ppMs: number; chatMs: number; completionTokens: number };
  console.log(`${f}: pp ${r.promptTokens} tok in ${Math.round(r.ppMs)} ms (${(r.promptTokens / r.ppMs * 1000).toFixed(0)} tok/s); chat ${Math.round(r.chatMs)} ms, ${r.completionTokens} tok out`);
  await page.close();
}
await browser.close(); await s.close();
