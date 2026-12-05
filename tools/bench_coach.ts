// S3 coach selection bench (A18), building host only (D1 "bench"). Every coach candidate runs in
// real headless Chromium through the same coach code as guided mode:
//  (a) verified-hint rate: level 1, 2 and 3 hints on every fixture position (fixtures/coach/),
//      counting hints that pass the verifier unchanged;
//  (b) coached learner: the simulated learner (L1 with random blunders) follows level-3 hints
//      against L2; its score is compared with no coach and with the deterministic (rules) coach.
// Resumable: results are appended to artifacts/bench/S3/<coach>.json.
//
//   npx tsx tools/bench_coach.ts --fixtures --only smollm2-360m,qwen2.5-0.5b [--threads 4]
//   npx tsx tools/bench_coach.ts --learner --only none,rules,smollm2-360m [--games 20]
//   npx tsx tools/bench_coach.ts --report        # docs/evidence/S3/eval/* and coach_selection.md
import { chromium, type Page } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serve, openArena } from './harness';
import { planMove } from '../src/coach/hints';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const has = (n: string) => process.argv.includes(n);
const OUT = path.join(ROOT, arg('--out') ?? 'artifacts/bench/S3');
const read = <T>(rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T;
const threads = Number(arg('--threads') ?? 4);
const games = Number(arg('--games') ?? 20);
const only = arg('--only')?.split(',') ?? [];
mkdirSync(OUT, { recursive: true });

// learner setup (recorded with every result): a blunder replaces the move with a random legal one;
// otherwise the learner plays the hinted move with probability followProb, else its own L1 move
export const LEARNER = {
  blunderRate: Number(arg('--blunder') ?? 0.1), followProb: Number(arg('--follow') ?? 1), opponent: (arg('--opponent') ?? 'L2'),
  maxPlies: 160, seed: 3,
};
export const SHIP = { verifiedRate: 0.95, deltaPp: 10 } as const;

interface FixtureRow { id: string; level: number; source: string; problems: string[]; text: string; move: string | null; raw: string | null; ms: number }
interface GameRow { g: number; learner: string; opening: string; result: string; termination: string; plies: number; score: number; hints: number; coachHints: number; fallbacks: number; followed: number; blunders: number; ms: number }
interface Store { coach: string; fixtures?: FixtureRow[]; learner?: GameRow[]; started?: string }

const fileOf = (coach: string) => path.join(OUT, `${coach.replace(/[^a-z0-9.-]+/gi, '_')}.json`);
const loadStore = (coach: string): Store => (existsSync(fileOf(coach)) ? JSON.parse(readFileSync(fileOf(coach), 'utf8')) : { coach });
const save = (s: Store) => writeFileSync(fileOf(s.coach), JSON.stringify(s, null, 1) + '\n');
const log = (s: string) => { const line = `${new Date().toISOString()} ${s}`; console.log(line); writeFileSync(path.join(OUT, 'bench.log'), line + '\n', { flag: 'a' }); };
const spec = (c: string) => (c === 'none' || c === 'rules' ? c : `preset:${c}`);

type Hook = Record<string, (...a: unknown[]) => Promise<unknown>>;
const call = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => ((window as unknown as { __pawnstorm: Hook }).__pawnstorm[f as string])(...(a as unknown[])), [fn, args] as const) as Promise<T>;

async function main() {
  if (has('--report')) return report();
  const site = await serve({ root: arg('--root') ?? 'dist-test' });
  const browser = await chromium.launch();
  try {
    for (const coach of only) {
      // a fresh page per candidate: one model in memory at a time
      const page = await openArena(browser, site.url, (l) => { if (/\[(coach|learner|arena)\]|pageerror/.test(l)) log(l); });
      if (!page) throw new Error('arena page did not load (is dist-test a test build?)');
      const store = loadStore(coach);
      store.started ??= new Date().toISOString();
      if (has('--fixtures') && coach !== 'none' && !store.fixtures) {
        const positions = read<{ positions: { id: string; fen: string; last_move: { uci: string; san: string } | null }[] }>('fixtures/coach/positions.json').positions;
        const items = positions.slice(0, Number(arg('--limit') ?? positions.length)).map((p) => ({ id: p.id, fen: p.fen, last: p.last_move ? { uci: p.last_move.uci, san: p.last_move.san } : null }));
        log(`fixtures ${coach}: ${items.length} positions x 3 levels`);
        store.fixtures = await call<FixtureRow[]>(page, 'coachFixtureHints', spec(coach), items, [1, 2, 3], threads);
        save(store);
        const ok = store.fixtures.filter((r) => r.source === 'coach').length;
        log(`fixtures ${coach}: ${ok}/${store.fixtures.length} passed unchanged`);
      }
      if (has('--learner')) {
        const openings = read<{ openings: { id: string; moves: string[] }[] }>('fixtures/openings.json').openings;
        store.learner ??= [];
        while (store.learner.length < games) {
          const g = store.learner.length;
          const rows = await call<GameRow[]>(page, 'learnerGames', { coach: spec(coach), games: g + 2, seed: LEARNER.seed, maxPlies: LEARNER.maxPlies, followProb: LEARNER.followProb, blunderRate: LEARNER.blunderRate, opponent: LEARNER.opponent, openings, threads, from: g });
          store.learner.push(...rows);
          save(store);
          const s = store.learner.reduce((a, r) => a + r.score, 0);
          log(`learner ${coach}: ${store.learner.length}/${games} games, score ${s}/${store.learner.length}`);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
    await site.close();
  }
}

// ---- report

/** Wilson 95% interval for a proportion. */
function wilson(k: number, n: number) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [k === 0 ? 0 : Math.max(0, c - h), k === n ? 1 : Math.min(1, c + h)];
}

function report() {
  const evalDir = path.join(ROOT, 'docs/evidence/S3/eval');
  mkdirSync(evalDir, { recursive: true });
  const candidates = only.length ? only : ['none', 'rules', 'lfm2.5-230m-chess', 'smollm2-360m', 'qwen2.5-0.5b', 'qwen3-0.6b', 'gemma3-1b', 'llama3.2-1b'];
  const manifest = read<{ models: { id: string; params_b: number; size: number }[] }>('scripts/model_manifest.json').models;
  const positions = new Map(read<{ positions: { id: string; fen: string }[] }>('fixtures/coach/positions.json').positions.map((p) => [p.id, p.fen]));
  const plans = new Map([...positions].map(([id, fen]) => [id, planMove(fen)]));
  const rows = candidates.filter((c) => existsSync(fileOf(c))).map((c) => {
    const s = loadStore(c);
    const fx = s.fixtures ?? [];
    // how often the shown hint points where the rules coach does (a usefulness hint, not the ship rule)
    const l3 = fx.filter((r) => r.level === 3 && r.source === 'coach');
    const l2 = fx.filter((r) => r.level === 2 && r.source === 'coach');
    const agree3 = l3.filter((r) => r.move && plans.get(r.id)?.move.san.replace(/[+#]$/, '') === r.move.replace(/[+#]$/, '')).length;
    const agree2 = l2.filter((r) => { const pl = plans.get(r.id); return pl && new RegExp(`\\bon ${pl.move.from}\\b`).test(r.text); }).length;
    const m = manifest.find((x) => x.id === c);
    const passed = fx.filter((r) => r.source === 'coach' || r.source === 'rules').length;
    const byLevel = [1, 2, 3].map((l) => { const x = fx.filter((r) => r.level === l); return { level: l, n: x.length, passed: x.filter((r) => r.source === 'coach' || r.source === 'rules').length }; });
    const ln = s.learner ?? [];
    const score = ln.reduce((a, r) => a + r.score, 0);
    const problems: Record<string, number> = {};
    for (const r of fx) for (const p of r.problems) { const k = p.replace(/\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O(?:-O)?)[+#=QRBN]*/g, '<move>').replace(/\b[a-h][1-8]\b/g, '<sq>').replace(/\(.*\)/, '').slice(0, 60); problems[k] = (problems[k] ?? 0) + 1; }
    return {
      coach: c,
      within_d1: m ? m.params_b <= 1 && m.size <= 1e9 : true,
      fixtures: fx.length ? { agree_with_rules: { level2: l2.length ? agree2 / l2.length : null, level3: l3.length ? agree3 / l3.length : null }, hints: fx.length, passed, rate: passed / fx.length, ci95: wilson(passed, fx.length), by_level: byLevel, median_ms: median(fx.map((r) => r.ms)), top_problems: Object.entries(problems).sort((a, b) => b[1] - a[1]).slice(0, 8) } : null,
      learner: ln.length ? { games: ln.length, score, pct: score / ln.length, ci95: wilson(score, ln.length), hints: sum(ln.map((r) => r.hints)), coach_hints: sum(ln.map((r) => r.coachHints)), fallbacks: sum(ln.map((r) => r.fallbacks)), followed: sum(ln.map((r) => r.followed)), blunders: sum(ln.map((r) => r.blunders)), plies: sum(ln.map((r) => r.plies)) } : null,
    };
  });
  const base = rows.find((r) => r.coach === 'none')?.learner;
  const det = rows.find((r) => r.coach === 'rules')?.learner;
  const decisions = rows.filter((r) => r.coach !== 'none' && r.coach !== 'rules').map((r) => {
    const a = r.fixtures ? r.fixtures.rate >= SHIP.verifiedRate : false;
    const delta = r.learner && base ? (r.learner.pct - base.pct) * 100 : null;
    const detDelta = det && base ? (det.pct - base.pct) * 100 : null;
    const b = delta !== null && detDelta !== null ? delta - detDelta >= SHIP.deltaPp : false;
    return { coach: r.coach, within_d1: r.within_d1, verified_rate: r.fixtures?.rate ?? null, rule_a: a, learner_games: r.learner?.games ?? 0, delta_pp: delta, rules_delta_pp: detDelta, rule_b: b, ships: a && b && r.within_d1 };
  });
  const winner = decisions.filter((d) => d.ships).sort((x, y) => (y.delta_pp ?? 0) - (x.delta_pp ?? 0))[0] ?? null;
  const out = { generated: new Date().toISOString(), learner_setup: LEARNER, ship_rule: SHIP, rows, decisions, default_coach: winner ? `preset:${winner.coach}` : 'rules' };
  writeFileSync(path.join(evalDir, 'coach_eval.json'), JSON.stringify(out, null, 1) + '\n');
  // recorded real model outputs for the verifier's unit tests (a sample per candidate)
  const recorded: unknown[] = [];
  for (const c of candidates.filter((x) => x !== 'none' && x !== 'rules' && existsSync(fileOf(x)))) {
    for (const r of (loadStore(c).fixtures ?? []).filter((x) => x.raw !== null).slice(0, 60)) recorded.push({ coach: c, id: r.id, level: r.level, raw: r.raw, source: r.source });
  }
  if (recorded.length) writeFileSync(path.join(ROOT, 'fixtures/coach/model_outputs.json'), JSON.stringify({ meta: { generator: 'tools/bench_coach.ts --report', note: 'real coach replies recorded on the building host; used only to test the parser and verifier (never as model evidence)' }, outputs: recorded }, null, 1) + '\n');
  writeFileSync(path.join(ROOT, 'docs/evidence/S3/coach_selection.md'), markdown(out, rows, decisions));
  console.log(JSON.stringify(decisions, null, 1));
  console.log(`default coach: ${out.default_coach}`);
}

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(100 * x).toFixed(1)}%`);
const ci = (c: number[] | undefined) => (c ? `${(100 * c[0]).toFixed(0)}–${(100 * c[1]).toFixed(0)}%` : '—');

type Rows = ReturnType<typeof Array.prototype.slice>;
function markdown(out: { default_coach: string; learner_setup: typeof LEARNER; generated: string }, rows: Rows, decisions: Rows): string {
  const R = rows as { coach: string; within_d1: boolean; fixtures: { hints: number; passed: number; rate: number; ci95: number[]; by_level: { level: number; n: number; passed: number }[]; median_ms: number; agree_with_rules: { level2: number | null; level3: number | null }; top_problems: [string, number][] } | null; learner: { games: number; score: number; pct: number; ci95: number[]; hints: number; coach_hints: number; fallbacks: number } | null }[];
  const D = decisions as { coach: string; within_d1: boolean; verified_rate: number | null; rule_a: boolean; delta_pp: number | null; rules_delta_pp: number | null; rule_b: boolean; ships: boolean }[];
  const setupA = ['none', 'rules'].map((c) => { const f = path.join(ROOT, 'artifacts/bench/S3-setupA', `${c}.json`); if (!existsSync(f)) return null; const l = (JSON.parse(readFileSync(f, 'utf8')) as Store).learner ?? []; return `${c} ${l.reduce((a, r) => a + r.score, 0)}/${l.length}`; }).filter(Boolean);
  const name = (c: string) => (c === 'none' ? 'no coach' : c === 'rules' ? 'rules (deterministic hints)' : c);
  const lines = [
    '# Coach selection (S3, A18)',
    '',
    `Generated by \`npx tsx tools/bench_coach.ts --report\` on ${out.generated.slice(0, 10)} from \`docs/evidence/S3/eval/coach_eval.json\`. Building host, CPU only, real models in headless Chromium through the same coach code as guided mode.`,
    '',
    `**Decision: the default coach is \`${out.default_coach}\`.**${out.default_coach === 'rules' ? ' No coach SLM met the ship rule, so guided mode ships with the deterministic hints, and every coach SLM stays selectable as an experimental coach (Models screen, "Coach me"). Their hints are still verified before they are shown.' : ''}`,
    '',
    '## Ship rule (plan, "Coach (S3)")',
    '',
    'A coach SLM becomes the default in guided mode only if all of these hold:',
    '',
    '- **(a)** ≥ 95% of its shown hints pass the verifier unchanged.',
    '- **(b)** The simulated learner that follows its hints gains ≥ 10 percentage points more against L2 than when following the deterministic hints.',
    '- **(D1)** The model has at most 1B parameters and takes at most 1 GB on disk.',
    '',
    '## (a) Verified hints on the fixture positions',
    '',
    'There are 112 positions in `fixtures/coach/positions.json`, and each candidate gives one hint per level: 336 hints per candidate.',
    '',
    'A hint passes only if all of these are true:',
    '',
    '- Every move, square, piece and claim in it is true on the board.',
    '- It keeps to its level: no move at levels 1 and 2, and a legal move at level 3.',
    '- It points at something on the board.',
    '- At level 2, it names one of your pieces that can move.',
    '',
    'Level 2 and level 3 answers are grammar-constrained, the same way `constrained` move mode is. At level 2 the sentence must start by naming one of your movable pieces; at level 3 the move must be legal. The model still chooses the piece or the move and writes the rest of the sentence.',
    '',
    '| Coach | Passed unchanged | Rate (95% CI) | L1 / L2 / L3 | Agrees with rules: L2 piece / L3 move | Median ms per hint |',
    '|---|---|---|---|---|---|',
    ...R.filter((r) => r.fixtures).map((r) => { const f = r.fixtures!; return `| ${name(r.coach)} | ${f.passed}/${f.hints} | ${pct(f.rate)} (${ci(f.ci95)}) | ${f.by_level.map((b) => `${b.passed}/${b.n}`).join(' · ')} | ${pct(f.agree_with_rules.level2)} / ${pct(f.agree_with_rules.level3)} | ${f.median_ms} |`; }),
    '',
    'The "agrees with rules" columns are not part of the ship rule. They show how often a verified hint points at the same piece or move as the rules coach. A hint can be true and still unhelpful.',
    '',
    '## (b) The coached learner',
    '',
    `The learner is the L1 ladder bot. With probability ${out.learner_setup.blunderRate} per move it blunders: it plays a random legal move. Otherwise it plays the shown level-3 hint's move${out.learner_setup.followProb < 1 ? ` with probability ${out.learner_setup.followProb}` : ''}, or its own L1 move when it has no coach.`,
    '',
    `The opponent is ${out.learner_setup.opponent}. Colours alternate, and openings come from \`fixtures/openings.json\`. Games are capped at ${out.learner_setup.maxPlies} plies and a game that reaches the cap is scored as a draw. Seed ${out.learner_setup.seed}, with the same random draws in every condition.`,
    '',
    '| Coach | Learner score vs L2 | 95% CI | Hints shown (coach / fallback) |',
    '|---|---|---|---|',
    ...R.filter((r) => r.learner).map((r) => { const l = r.learner!; return `| ${name(r.coach)} | ${l.score}/${l.games} (${pct(l.pct)}) | ${ci(l.ci95)} | ${!l.hints ? '—' : r.coach === 'rules' ? `${l.hints} (rules)` : `${l.coach_hints} / ${l.fallbacks}`} |`; }),
    '',
    setupA.length ? `**An earlier setup was dropped because it could not tell coaches apart.** In it, the learner blundered at 0.25 and followed hints half the time. L2 won almost every game whatever the coach: ${setupA.join(', ')} (40 games each). The raw files are in \`artifacts/bench/S3-setupA/\` on the building host. The setup above follows every hint and blunders at 0.1, which is a literal reading of "a learner that follows its hints".` : '',
    '',
    '## Decision per candidate',
    '',
    '| Coach | Within D1 | (a) verified ≥ 95% | Learner gain over no coach | Rules coach gain | (b) ≥ +10 pp over rules | Ships |',
    '|---|---|---|---|---|---|---|',
    ...D.map((d) => `| ${d.coach} | ${d.within_d1 ? 'yes' : 'no'} | ${pct(d.verified_rate)} ${d.rule_a ? '✅' : '❌'} | ${d.delta_pp === null ? '—' : `${d.delta_pp.toFixed(1)} pp`} | ${d.rules_delta_pp === null ? '—' : `${d.rules_delta_pp.toFixed(1)} pp`} | ${d.rule_b ? '✅' : '❌'} | ${d.ships ? '**yes**' : 'no'} |`),
    '',
    '## Most common reasons a hint was refused',
    '',
    ...R.filter((r) => r.fixtures && r.fixtures.top_problems.length).map((r) => `- **${name(r.coach)}:** ${r.fixtures!.top_problems.slice(0, 4).map(([k, n]) => `${k} (${n})`).join('; ')}`),
    '',
    '## Limitations',
    '',
    '- One building host with a shared 4-thread cloud CPU. Hint latency is indicative only, and phones are slower.',
    '- 20 learner games per coach SLM and 40 per baseline. The intervals are wide, and the table shows them.',
    '- LFM2.5-230M-Chess cannot write sentences. As a coach it picks the move, and the words come from board facts about that move (`moveCoach`). Its verified rate therefore measures only whether it gives a legal move.',
    '- Llama 3.2 1B is outside D1 (1.24B parameters). It was measured but cannot ship.',
    '- Recorded replies in `fixtures/coach/model_outputs.json` test only the verifier and parser.',
    '',
  ];
  return lines.join('\n');
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

void main();
