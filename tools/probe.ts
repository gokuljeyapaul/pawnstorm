// Dev probe: load a preset in headless Chromium and time one real move prompt.
import { chromium } from 'playwright';
import { serve, openArena, loadPreset, chat, countPromptTokens, templatedTokens } from './harness';
import { buildMessages } from '../src/players/prompt';
import { Board } from '../src/game/rules';

const id = process.argv[2] ?? 'qwen2.5-0.5b';
const threads = process.argv[3] ? Number(process.argv[3]) : undefined;
const s = await serve({ root: 'dist-test', headers: 'coop-coep' });
const browser = await chromium.launch();
const page = (await openArena(browser, s.url, (l) => console.log('  page:', l)))!;
let t = Date.now();
console.log('load', await loadPreset(page, id, { threads }), Date.now() - t, 'ms');
const b = new Board('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
const ms = buildMessages({ fen: b.fen(), history: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], mode: 'listed', legalSan: b.legal().map((m) => m.san) });
console.log('count', await countPromptTokens(page, id, ms), 'templated', await templatedTokens(page, id, ms));
for (let i = 0; i < 3; i++) { t = Date.now(); const r = await chat<{ text: string; promptTokens: number; completionTokens: number }>(page, id, ms); console.log(Date.now() - t, 'ms', JSON.stringify(r)); }
await browser.close(); await s.close();
