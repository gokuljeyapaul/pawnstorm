// Dev probe (building host, not product): first-try and after-retry legality of prompt/retry
// variants on fixed middlegame positions, real models in headless Chromium.
//   npx tsx tools/probe_prompt.ts --models qwen3-0.6b --positions 60 --variants v1,v1t,v2t,v3t
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { serve, openArena, loadPreset, unloadPreset, chat } from './harness';
import { Board } from '../src/game/rules';
import { ladderMove } from '../src/players/ladder';
import { buildMessages, asciiBoard, type ChatMessage } from '../src/players/prompt';
import { parseReply, retryMessage } from '../src/players/parser';
import type { ParseResult } from '../src/game/types';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (n: string, d: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const models = arg('--models', 'qwen3-0.6b').split(',');
const nPos = Number(arg('--positions', '60'));
const variants = arg('--variants', 'v1,v1t,v2t,v3t').split(',');
const openings = JSON.parse(readFileSync(path.join(ROOT, 'fixtures/openings.json'), 'utf8')).openings as { moves: string[] }[];

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

// fixed positions: L1 vs L0 from the opening suite, sampled at plies 10..70
function positions(n: number) {
  const out: { fen: string; history: string[] }[] = [];
  const r = rng(42);
  for (let g = 0; out.length < n; g++) {
    const b = new Board();
    for (const m of openings[g % openings.length].moves) b.play(m);
    const target = 10 + Math.floor(r() * 60);
    const rr = rng(1000 + g);
    while (b.history().length < target && !b.outcome().over) {
      const lvl = b.turn() === 'w' ? 'L1' : 'L0';
      b.play(ladderMove(lvl, b.fen(), rr));
    }
    if (!b.outcome().over && b.legal().length > 1) out.push({ fen: b.fen(), history: b.history() });
  }
  return out;
}

const PIECE: Record<string, string> = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
function grouped(legal: string[]) {
  const g = new Map<string, string[]>();
  for (const m of legal) {
    const k = m.startsWith('O-O') ? 'King' : PIECE[m[0]] ?? 'Pawn';
    g.set(k, [...(g.get(k) ?? []), m]);
  }
  return ['King', 'Queen', 'Rook', 'Bishop', 'Knight', 'Pawn'].filter((k) => g.has(k)).map((k) => `${k}: ${g.get(k)!.join(', ')}`).join('\n');
}

const HINTS = `How to read the moves: a move ending in # is checkmate and wins the game at once, so always play it. ` +
  `A move ending in + gives check. A move with x captures a piece; capturing a queen or rook is usually good. ` +
  `Avoid moving a piece to a square where it can simply be taken.\n`;
function v2(fen: string, history: string[], legal: string[], lastError: string | null, group: boolean, hints = false): ChatMessage[] {
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const system = `You are a chess player playing ${side}. You will be given the position and the list of your legal moves. ` +
    `Choose the best move from that list and copy it exactly.\n` + (hints ? HINTS : '') +
    `Answer in this format and nothing else:\nMove: <one move from the list>\nReason: <one short sentence>`;
  const hist = history.length ? history.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ') : '(none)';
  const lines = [
    `Board (White uppercase, Black lowercase):\n${asciiBoard(fen)}`,
    `FEN: ${fen}`,
    `Moves so far: ${hist}`,
    `You play ${side}. Your legal moves (answer with exactly one of these):\n${group ? grouped(legal) : legal.join(', ')}`,
  ];
  if (lastError) lines.push(`${lastError} Choose a different move from the list above.`);
  return [{ role: 'system', content: system }, { role: 'user', content: lines.join('\n\n') }];
}

interface Variant { build: (fen: string, h: string[], legal: string[], err: string | null) => ChatMessage[]; retryTemp: number | null; think?: boolean; }
const VARIANTS: Record<string, Variant> = {
  v1: { build: (fen, history, legalSan, lastError) => buildMessages({ fen, history, mode: 'listed', legalSan, lastError }), retryTemp: null },
  v1t: { build: (fen, history, legalSan, lastError) => buildMessages({ fen, history, mode: 'listed', legalSan, lastError }), retryTemp: 0.8 },
  v2t: { build: (f, h, l, e) => v2(f, h, l, e, false), retryTemp: 0.8 },
  v3t: { build: (f, h, l, e) => v2(f, h, l, e, true), retryTemp: 0.8 },
  v4t: { build: (f, h, l, e) => v2(f, h, l, e, false, true), retryTemp: 0.8 },
  v4think: { build: (f, h, l, e) => v2(f, h, l, e, false, true), retryTemp: 0.8, think: true },
};

async function main() {
  const set = arg('--set', 'mid');
  const mates = JSON.parse(readFileSync(path.join(ROOT, 'fixtures/positions/mates.json'), 'utf8'));
  const mateList = (Array.isArray(mates) ? mates : mates.mateIn1 ?? mates.mate_in_1 ?? mates.positions) as { fen: string; depth?: number; mate_in?: number }[];
  const limitN = Number(arg('--limit', '0'));
  const pos0 = set === 'mate1' ? mateList.filter((m) => (m.mate_in ?? m.depth ?? 1) === 1).map((m) => ({ fen: m.fen, history: [] as string[] })) : positions(nPos);
  const pos = limitN ? pos0.slice(0, limitN) : pos0;
  const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  const browser = await chromium.launch();
  const results: Record<string, unknown> = {};
  mkdirSync(path.join(ROOT, 'artifacts/probe'), { recursive: true });
  try {
    for (const id of models) {
      const page = await openArena(browser, server.url, () => {});
      if (!page) throw new Error('arena did not start');
      await loadPreset(page, id, { threads: 4 });
      for (const vn of variants) {
        const v = VARIANTS[vn];
        let first = 0, final = 0, ms = 0, captures = 0, checks = 0, mates = 0, toks = 0;
        const errs: Record<string, number> = {};
        for (const [i, p] of pos.entries()) {
          const legal = new Board(p.fen).legal().map((m) => m.san);
          let err: string | null = null; let parse: ParseResult | null = null;
          for (let a = 1; a <= 3; a++) {
            const sampling = a > 1 && v.retryTemp !== null ? { temperature: v.retryTemp, seed: 1 + i * 10 + a } : undefined;
            const t0 = Date.now();
            const r = await chat<{ text: string; completionTokens?: number }>(page, id, v.build(p.fen, p.history, legal, err), v.think ? 1024 : 48, sampling, undefined, v.think ? { enable_thinking: true } : undefined);
            if (v.think) { toks += r.completionTokens ?? 0; r.text = r.text.replace(/<think>[\s\S]*?(<\/think>|$)/, '').trim(); }
            ms += Date.now() - t0;
            parse = parseReply(r.text, p.fen);
            if (parse.ok) { if (a === 1) first++; final++; if (parse.san.includes('x')) captures++; if (/[+#]/.test(parse.san)) checks++; if (parse.san.endsWith('#')) mates++; break; }
            errs[parse.error] = (errs[parse.error] ?? 0) + 1;
            err = retryMessage(parse);
          }
        }
        const row = { set, n: pos.length, mates, first_try_legal: first / pos.length, final_legal: final / pos.length, captures, checks, errors: errs, avg_ms_per_position: Math.round(ms / pos.length), avg_completion_tokens: Math.round(toks / pos.length) };
        results[`${id}/${vn}/${set}`] = row;
        console.log(id, vn, JSON.stringify(row));
        writeFileSync(path.join(ROOT, `artifacts/probe/prompt_variants_${set}.json`), JSON.stringify(results, null, 1));
      }
      await unloadPreset(page, id);
      await page.close();
    }
  } finally { await browser.close(); await server.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
