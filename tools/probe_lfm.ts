// Dev probe (building host): find the input layout LFM2.5-230M-Chess expects, by measurement.
// The model card describes an 80-token prompt (64 squares, side to move, castling, en passant
// file, halfmove clock, repetition count, last 8 plies) followed by an eval token, a value token,
// <|bestmove|> and one move token. We try layout variants and keep the one whose *unmasked*
// greedy move is legal most often (a wrong layout gives near-zero legality).
//   npx tsx tools/probe_lfm.ts [--file LFM2.5-230M-Chess.Q8_0.gguf] [--n 40]
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serve, openArena } from './harness';
import { Board } from '../src/game/rules';
import { ladderMove } from '../src/players/ladder';
import type { Page } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (n: string, d: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const file = arg('--file', 'LFM2.5-230M-Chess.Q8_0.gguf');
const N = Number(arg('--n', '40'));
const openings = JSON.parse(readFileSync(path.join(ROOT, 'fixtures/openings.json'), 'utf8')).openings as { moves: string[] }[];
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

interface Pos { fen: string; uci: string[] }
function positions(n: number): Pos[] {
  const out: Pos[] = []; const r = rng(42);
  for (let g = 0; out.length < n; g++) {
    const b = new Board();
    for (const m of openings[g % openings.length].moves) b.play(m);
    const target = 10 + Math.floor(r() * 50); const rr = rng(1000 + g);
    while (b.history().length < target && !b.outcome().over) b.play(ladderMove(b.turn() === 'w' ? 'L2' : 'L1', b.fen(), rr));
    if (!b.outcome().over) out.push({ fen: b.fen(), uci: (b.raw().history({ verbose: true }) as { lan: string }[]).map((m) => m.lan) });
  }
  return out;
}

function squares(fen: string, order: 'rank8first' | 'rank1first'): string[] {
  const rows = fen.split(' ')[0].split('/'); // rank 8 .. rank 1
  const grid = rows.map((row) => { const c: string[] = []; for (const ch of row) { if (/\d/.test(ch)) for (let k = 0; k < Number(ch); k++) c.push('.'); else c.push(ch); } return c; });
  const ranks = order === 'rank8first' ? grid : [...grid].reverse();
  return ranks.flat();
}
function encode(p: Pos, v: { order: 'rank8first' | 'rank1first'; pad: 'none' | 'empty'; bos: boolean }): string {
  const [, stm, cast, ep, hm] = p.fen.split(' ');
  const parts: string[] = [];
  parts.push('<|pos|>');
  for (const s of squares(p.fen, v.order)) parts.push(`<c:${s}>`);
  parts.push(`<stm:${stm}>`, `<cast:${cast}>`, `<ep:${ep === '-' ? '-' : ep[0]}>`, `<hm:${Math.min(25, Number(hm))}>`, '<rep:0>');
  parts.push('<|hist|>');
  const last = p.uci.slice(-8);
  if (v.pad === 'empty') for (let i = last.length; i < 8; i++) parts.push('<c:.>');
  for (const m of last) parts.push(`<m:${m}>`);
  parts.push('<|eval|>');
  return parts.join('');
}

const call = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => ((window as unknown as { __pawnstorm: Record<string, (...x: unknown[]) => unknown> }).__pawnstorm[f as string])(...(a as unknown[])), [fn, args] as const) as Promise<T>;

async function main() {
  // the model's added-token map, from the pinned upstream revision (cached under artifacts/)
  const tokFile = path.join(ROOT, 'artifacts/cards/lfm_token_ids.json');
  if (!existsSync(tokFile)) {
    const res = await fetch('https://huggingface.co/mlabonne/LFM2.5-230M-Chess/resolve/341bfd2ea4b696cda7d2016d4a721f27eb9cf34d/token_ids.json');
    if (!res.ok) throw new Error(`token_ids.json: HTTP ${res.status}`);
    mkdirSync(path.dirname(tokFile), { recursive: true });
    writeFileSync(tokFile, await res.text());
  }
  const tokenIds = JSON.parse(readFileSync(tokFile, 'utf8')) as Record<string, number>;
  const pos = positions(N);
  const server = await serve({ root: 'dist-test', headers: 'coop-coep' });
  const browser = await chromium.launch();
  try {
    const page = (await openArena(browser, server.url, () => {}))!;
    await call(page, 'loadFile', 'lfm', file, 4);
    const sample = encode(pos[0], { order: 'rank8first', pad: 'none', bos: true });
    const toks = await call<number[]>(page, 'tokenizeRaw', 'lfm', sample);
    console.log(`tokens for a full-history prompt incl. BOS and <|eval|>: ${toks.length}; first ${toks.slice(0, 3).join(',')}`);
    const name = new Map(Object.entries(tokenIds).map(([k, v]) => [v, k]));
    type LP = { logprobs: { content: { id: number; top_logprobs: { id: number; logprob: number }[] }[] } };
    const top = async (prompt: string, k: number, bias?: Record<string, number>) => {
      const r = await call<LP>(page, 'complete', 'lfm', prompt, { max_tokens: 1, temperature: 0, logprobs: k, logit_bias: bias });
      const c = r.logprobs.content[0];
      return { id: name.get(c.id) ?? String(c.id), top: c.top_logprobs.map((t) => ({ tok: name.get(t.id) ?? String(t.id), p: Math.exp(t.logprob) })) };
    };
    for (const order of ['rank8first', 'rank1first'] as const) {
      let legalTop = 0, ms = 0, legalMass = 0; const values: string[] = [];
      for (const p of pos) {
        const prompt = encode(p, { order, pad: 'none', bos: true });
        const t0 = Date.now();
        const ev = await top(prompt, 1);
        const vt = /^<v:\d+>$/.test(ev.id) ? ev.id : '<v:32>';
        values.push(ev.id);
        const mv = await top(prompt + vt + '<|bestmove|>', 20);
        ms += Date.now() - t0;
        const legal = new Set(new Board(p.fen).legal().map((m) => m.uci));
        const m = /^<m:([a-h][1-8][a-h][1-8][qrbn]?)>$/.exec(mv.id);
        if (m && legal.has(m[1])) legalTop++;
        legalMass += mv.top.filter((t) => legal.has(t.tok.slice(3, -1))).reduce((a, t) => a + t.p, 0);
      }
      console.log(JSON.stringify({ order, n: pos.length, unmasked_top1_legal: legalTop / pos.length, legal_mass_top20: +(legalMass / pos.length).toFixed(3), value_tokens_ok: values.filter((x) => /^<v:\d+>$/.test(x)).length, sample_values: values.slice(0, 6), ms_per_move: Math.round(ms / pos.length) }));
    }
  } finally { await browser.close(); await server.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
