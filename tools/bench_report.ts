// Turns the S0 selection bench (artifacts/bench/S0/*.json) into committed evidence:
// docs/evidence/S0/eval/model_selection.json, sample PGNs and docs/evidence/S0/model_selection.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fitRatings, scoreOf, type GameResult } from '../src/bench/ratings';
import { toPgn } from '../src/game/pgn';
import type { GameRecord } from '../src/game/types';
import { illegalStats } from './bench_stats';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BENCH = path.join(ROOT, 'artifacts/bench/S0');
const EV = path.join(ROOT, 'docs/evidence/S0');
const read = <T>(p: string) => JSON.parse(readFileSync(p, 'utf8')) as T;
const manifest = read<{ models: { id: string; name: string; file: string; params_b: number; size: number; quant: string; license: string; sha256: string; repo: string; revision: string }[] }>(path.join(ROOT, 'scripts/model_manifest.json')).models;

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const q = (xs: number[], p: number) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function sideOf(r: GameRecord, id: string): 'white' | 'black' { return r.white === `model:${id}` ? 'white' : 'black'; }
function modelScore(r: GameRecord, id: string): number { const s = scoreOf(r.result)!; return sideOf(r, id) === 'white' ? s : 1 - s; }

export function report() {
  const ladder: GameRecord[] = existsSync(path.join(BENCH, 'ladder.json')) ? read(path.join(BENCH, 'ladder.json')) : [];
  const results: GameResult[] = ladder.map((r) => ({ white: r.white, black: r.black, score: scoreOf(r.result)! }));
  const cands: Record<string, unknown>[] = [];
  const samples: Record<string, GameRecord[]> = {};
  for (const m of manifest) {
    const f = path.join(BENCH, `${m.id}.json`);
    if (!existsSync(f)) continue;
    const st = read<{ load?: { threads: number; multithread: boolean; load_ms: number; runtimeVersion: string; crossOriginIsolated: boolean }; peak_rss_mb: number; batches: Record<string, GameRecord[]> }>(f);
    const games = Object.values(st.batches).flat();
    for (const r of games) results.push({ white: r.white, black: r.black, score: scoreOf(r.result)! });
    const by = (opp: string) => games.filter((r) => r.white === opp || r.black === opp);
    const summary = (gs: GameRecord[]) => {
      const sc = gs.map((r) => modelScore(r, m.id));
      return { games: gs.length, wins: sc.filter((s) => s === 1).length, draws: sc.filter((s) => s === 0.5).length, losses: sc.filter((s) => s === 0).length, score: gs.length ? mean(sc) : null };
    };
    const stats = games.map((r) => illegalStats(r, sideOf(r, m.id)));
    const turns = stats.reduce((a, s) => a + s.turns, 0);
    const firstFails = stats.reduce((a, s) => a + s.firstAttemptFailures, 0);
    const attempts = games.flatMap((r) => [...r.moves.filter((x) => x.by === sideOf(r, m.id)).flatMap((x) => x.attempts ?? []), ...(r.forfeit ? r.forfeit.attempts : [])]);
    const turnLatency = games.flatMap((r) => r.moves.filter((x) => x.by === sideOf(r, m.id) && x.latencyMs).map((x) => x.latencyMs!));
    const terminations: Record<string, number> = {};
    for (const r of games) terminations[r.termination] = (terminations[r.termination] ?? 0) + 1;
    const errors: Record<string, number> = {};
    for (const a of attempts) if (!a.parse.ok) errors[a.parse.error] = (errors[a.parse.error] ?? 0) + 1;
    const vsL0 = summary(by('ladder:L0'));
    cands.push({
      id: m.id, name: m.name, params_b: m.params_b, quant: m.quant, file_mb: Math.round(m.size / 1e6), license: m.license,
      threads: st.load?.threads, multithread: st.load?.multithread, cross_origin_isolated: st.load?.crossOriginIsolated, load_ms: st.load?.load_ms, peak_rss_mb: st.peak_rss_mb,
      overall: summary(games), vs_L0: vsL0, vs_L1: summary(by('ladder:L1')),
      model_turns: turns, illegal_before_retries: turns ? firstFails / turns : null, illegal_replies_total: attempts.filter((a) => !a.parse.ok).length,
      forfeits: stats.filter((s) => s.forfeit).length, forfeit_rate_per_game: games.length ? stats.filter((s) => s.forfeit).length / games.length : null,
      error_kinds: errors, terminations, avg_plies: mean(games.map((r) => r.moves.length)),
      latency_ms_p50: q(turnLatency, 0.5), latency_ms_p95: q(turnLatency, 0.95),
      attempt_latency_ms_p50: q(attempts.map((a) => a.latencyMs), 0.5),
      completion_tokens_avg: mean(attempts.map((a) => a.completionTokens ?? NaN).filter(Number.isFinite)),
      prompt_tokens_avg: mean(attempts.map((a) => a.promptTokens ?? NaN).filter(Number.isFinite)),
      within_d1: m.params_b <= 1.0 && m.size <= 1e9,
      meets_ship_rule: m.params_b <= 1.0 && m.size <= 1e9 && vsL0.games >= 40 && (vsL0.score ?? 0) >= 0.6 && turns > 0 && firstFails / turns <= 0.1,
    });
    const won = games.filter((r) => modelScore(r, m.id) === 1);
    samples[m.id] = [by('ladder:L0')[0], ...(won.length ? [won[0]] : []), by('ladder:L1')[0]].filter(Boolean);
  }
  const ratings = fitRatings(results);
  const eligible = cands.filter((c) => c.meets_ship_rule).sort((a, b) => ((b.overall as { score: number }).score - (a.overall as { score: number }).score));
  const default_opponent = eligible.length ? `preset:${eligible[0].id}` : 'ladder:L1';
  const bestSlm = [...cands].sort((a, b) => ((b.overall as { score: number }).score - (a.overall as { score: number }).score))[0];
  const out = {
    generated: new Date().toISOString(),
    host: { os: `${os.type()} ${os.release()}`, cpus: os.cpus().length, cpu: os.cpus()[0]?.model, ram_gb: Math.round(os.totalmem() / 2 ** 30) },
    rules: { opponents: { 'ladder:L0': 40, 'ladder:L1': 10 }, openings: 'fixtures/openings.json (colours swapped per opening)', max_plies: 200, move_mode: 'listed', illegal_policy: 'benchmark (forfeit after 2 retries)', temperature: 0, seeds: 'L0 batch i: seed 1+i; L1 batch i: seed 101+i' },
    ship_rule: 'within D1 (<= 1B parameters, <= 1 GB file), >= 40 games vs L0, score vs L0 >= 60% and illegal-move rate before retries <= 10%; best score among eligible ships as the default opponent, else L1',
    candidates: cands, ratings, default_opponent, best_slm: (bestSlm?.id as string | undefined) ?? null,
  };
  mkdirSync(path.join(EV, 'eval'), { recursive: true });
  mkdirSync(path.join(EV, 'pgn'), { recursive: true });
  writeFileSync(path.join(EV, 'eval/model_selection.json'), JSON.stringify(out, null, 1) + '\n');
  for (const [id, gs] of Object.entries(samples)) writeFileSync(path.join(EV, 'pgn', `${id}.pgn`), gs.map((g) => toPgn(g)).join('\n'));
  writeFileSync(path.join(EV, 'model_selection.md'), markdown(out));
  console.log(`report: ${cands.length} candidates, default opponent ${default_opponent}`);
}

function markdown(o: { generated: string; host: Record<string, unknown>; candidates: Record<string, unknown>[]; ratings: ReturnType<typeof fitRatings>; default_opponent: string; best_slm: string | null }): string {
  const c = o.candidates as Array<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const L: string[] = [];
  L.push('# S0 — default opponent, chosen by measurement (A05, O01)', '');
  L.push(`Generated ${o.generated} from \`artifacts/bench/S0/\` by \`npx tsx tools/bench_select.ts --report\`. Raw numbers: [eval/model_selection.json](eval/model_selection.json). Sample games: [pgn/](pgn/).`, '');
  L.push(`**Host:** ${o.host.cpus} × ${o.host.cpu}, ${o.host.ram_gb} GB RAM, ${o.host.os}. Real pinned GGUF weights, wllama (llama.cpp WebAssembly) in headless Chromium, CPU only, multi-threaded (cross-origin isolated).`, '');
  L.push('## Rules (D10)', '', '- Each candidate plays **40 games against L0** (20 openings from `fixtures/openings.json`, colours swapped) and **10 against L1** (5 more openings, colours swapped).', '- `listed` move mode (legal moves in the prompt), temperature 0 (greedy), fixed seeds, 200-ply cap (then a draw by adjudication).', '- Benchmark illegal-move policy: an illegal or unparseable reply is retried twice with the specific error; a third failure **forfeits the game**.', '- **Ship rule:** score vs L0 ≥ 60% and illegal-move rate before retries ≤ 10%; the best eligible candidate ships as the default opponent. Otherwise the default opponent is **L1** and the models stay available as "experimental".', '');
  L.push('## Decision', '');
  if (o.default_opponent.startsWith('preset:')) L.push(`**Default opponent: \`${o.default_opponent}\`.** It meets the ship rule (table below).`);
  else L.push(`**No candidate meets the ship rule. The default opponent is the ladder bot \`ladder:L1\`;** every SLM ships as "experimental". This is the finding, published with numbers as the plan requires.${o.best_slm ? ` The best-scoring SLM, \`${o.best_slm}\`, is the default model seat for watch mode and the CI real-model smoke.` : ''}`);
  L.push('');
  L.push('## Results', '');
  L.push('| Model | Params / file | vs L0 (W-D-L, score) | vs L1 (W-D-L, score) | Illegal before retries | Forfeits | Avg plies | Move latency p50 / p95 | Tokens out / turn | Peak browser RSS | Ship rule |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const x of c) {
    const s = (v: any) => (v.games ? `${v.wins}-${v.draws}-${v.losses}, ${pct(v.score)}` : '–'); // eslint-disable-line @typescript-eslint/no-explicit-any
    L.push(`| ${x.name} | ${x.params_b}B / ${x.file_mb} MB ${x.quant} | ${s(x.vs_L0)} | ${s(x.vs_L1)} | ${x.illegal_before_retries === null ? '–' : pct(x.illegal_before_retries)} (${x.model_turns} turns) | ${x.forfeits} / ${x.overall.games} games | ${x.avg_plies.toFixed(0)} | ${(x.latency_ms_p50 / 1000).toFixed(1)} s / ${(x.latency_ms_p95 / 1000).toFixed(1)} s | ${x.completion_tokens_avg.toFixed(0)} | ${x.peak_rss_mb} MB | ${x.within_d1 ? (x.meets_ship_rule ? '**meets**' : 'fails') : 'outside D1 (host bench only)'} |`);
  }
  if (c.some((x) => !x.within_d1)) L.push('', `**Outside D1:** ${c.filter((x) => !x.within_d1).map((x) => `${x.name} (${x.params_b}B parameters)`).join(', ')} exceeds D1's 1B-parameter cap for a shipped default, so it is a host-bench candidate and not eligible to ship by default. Its games are long (it plays legal moves for 100+ plies before forfeiting), about 30 minutes per pair on this host, so its selection run was stopped after ${c.filter((x) => !x.within_d1).map((x) => x.overall.games).join(', ')} games; the full run is part of the S4 tournament bench. Its row is partial and shown for information only.`);
  L.push('', '### Illegal-move table (every rejected reply, by kind)', '');
  const kinds = [...new Set(c.flatMap((x) => Object.keys(x.error_kinds)))].sort();
  L.push(`| Model | ${kinds.join(' | ')} | total rejected | model turns |`, `|---|${kinds.map(() => '---|').join('')}---|---|`);
  for (const x of c) L.push(`| ${x.name} | ${kinds.map((k) => x.error_kinds[k] ?? 0).join(' | ')} | ${x.illegal_replies_total} | ${x.model_turns} |`);
  L.push('', '### How games ended', '');
  const terms = [...new Set(c.flatMap((x) => Object.keys(x.terminations)))].sort();
  L.push(`| Model | ${terms.join(' | ')} |`, `|---|${terms.map(() => '---|').join('')}`);
  for (const x of c) L.push(`| ${x.name} | ${terms.map((t) => x.terminations[t] ?? 0).join(' | ')} |`);
  L.push('', '## Ladder ratings (relative to this app\'s ladder, L0 = 0, 95% CI)', '');
  L.push('Bradley–Terry fit over every bench game plus 240 ladder-vs-ladder anchor games. Not FIDE or online-site ratings. Shown only with ≥ 40 games against ≥ 2 opponents (D9).', '');
  L.push('| Player | Games | Opponents | Score | Rating | 95% CI |', '|---|---|---|---|---|---|');
  for (const r of o.ratings) L.push(`| ${r.player} | ${r.games} | ${r.opponents} | ${pct(r.score)} | ${r.rating === null ? (r.note ?? '–') : r.shown ? r.rating.toFixed(0) : 'hidden (below minimum)'} | ${r.ci95 && r.shown ? `${r.ci95[0].toFixed(0)} … ${r.ci95[1].toFixed(0)}` : '–'} |`);
  L.push('', '## What this does and does not show', '', '- Results hold for these exact files (sha256 in `scripts/model_manifest.json`), the `v1` prompt profile, `listed` mode and temperature 0, on this CPU.', '- The ladder bots are deliberately simple; beating L0 means "plays better than random legal moves", not "plays good chess".', '- Latency is wall-clock per model turn including retries, measured while the build host occasionally ran other work.', '- Move quality from a reference engine (average centipawn loss, blunder rate) is S4 (A23).', '');
  L.push('## Owner check (O01)', '', 'Read a few sample games in [pgn/](pgn/) (plain text). The owner confirms: *the comparison is fair and the games look like real (if weak) chess*.', '');
  return L.join('\n');
}
