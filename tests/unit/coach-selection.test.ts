// A18 — coach selection by measurement: every coach candidate's verified-hint rate on the fixture
// positions and its coached-learner score are measured against the deterministic (rules) coach,
// and the plan's ship rule is applied exactly in docs/evidence/S3/coach_selection.md.
// The runs themselves are the building host's `bench`: tools/bench_coach.ts.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadJson } from './fixtures';
import { parseCoachReply, settleHint } from '../../src/coach/coach';
import type { HintLevel } from '../../src/coach/types';

const DIR = 'docs/evidence/S3';
const evalPath = `${DIR}/eval/coach_eval.json`;
interface Row { coach: string; within_d1: boolean; fixtures: { hints: number; passed: number; rate: number; ci95: [number, number] } | null; learner: { games: number; score: number; pct: number; ci95: [number, number] } | null }
interface Decision { coach: string; within_d1: boolean; verified_rate: number | null; rule_a: boolean; learner_games: number; delta_pp: number | null; rules_delta_pp: number | null; rule_b: boolean; ships: boolean }
interface Eval { learner_setup: { blunderRate: number; followProb: number; opponent: string; maxPlies: number; seed: number }; ship_rule: { verifiedRate: number; deltaPp: number }; rows: Row[]; decisions: Decision[]; default_coach: string }
const manifest = loadJson<{ models: { id: string; params_b: number; size: number; ci: boolean }[] }>('scripts/model_manifest.json').models;
const positions = loadJson<{ positions: { id: string; fen: string; last_move: { uci: string; san: string } | null }[] }>('fixtures/coach/positions.json').positions;
const ev = existsSync(path.join(ROOT, evalPath)) ? loadJson<Eval>(evalPath) : null;

describe('A18 coach selection by measurement', () => {
  it('the bench evaluation is committed', () => { expect(ev, evalPath).not.toBeNull(); });
  it('the learner setup is the plan\'s: L1 with random blunders at a fixed rate, following hints, against L2', () => {
    expect(ev!.learner_setup.opponent).toBe('L2');
    expect(ev!.learner_setup.blunderRate).toBeGreaterThan(0);
    expect(ev!.learner_setup.followProb).toBeGreaterThan(0);
    expect(ev!.ship_rule).toEqual({ verifiedRate: 0.95, deltaPp: 10 });
  });
  it('the baselines (no coach, rules coach) played >= 40 learner games each', () => {
    for (const c of ['none', 'rules']) expect(ev!.rows.find((r) => r.coach === c)?.learner?.games, c).toBeGreaterThanOrEqual(40);
  });
  it('every chat SLM in the manifest was measured on every fixture position at all three levels, and in >= 20 learner games', () => {
    const chat = manifest.filter((m) => m.id !== 'lfm2.5-230m-chess');
    for (const m of chat) {
      const r = ev!.rows.find((x) => x.coach === m.id);
      expect(r?.fixtures?.hints, m.id).toBe(positions.length * 3);
      expect(r?.learner?.games, m.id).toBeGreaterThanOrEqual(20);
    }
  });
  it('rates and scores are consistent with their counts and carry 95% intervals', () => {
    for (const r of ev!.rows) {
      if (r.fixtures) { expect(r.fixtures.rate).toBeCloseTo(r.fixtures.passed / r.fixtures.hints, 9); expect(r.fixtures.ci95[0]).toBeLessThanOrEqual(r.fixtures.rate); expect(r.fixtures.ci95[1]).toBeGreaterThanOrEqual(r.fixtures.rate); }
      if (r.learner) { expect(r.learner.pct).toBeCloseTo(r.learner.score / r.learner.games, 9); expect(r.learner.ci95[0]).toBeLessThanOrEqual(r.learner.pct); }
    }
  });
  it('the ship rule is applied exactly: >= 95% verified, learner gain >= 10 points over the rules coach\'s, within D1', () => {
    const base = ev!.rows.find((r) => r.coach === 'none')!.learner!.pct;
    const rules = ev!.rows.find((r) => r.coach === 'rules')!.learner!.pct;
    for (const d of ev!.decisions) {
      const r = ev!.rows.find((x) => x.coach === d.coach)!;
      const m = manifest.find((x) => x.id === d.coach);
      expect(d.within_d1, d.coach).toBe(m ? m.params_b <= 1 && m.size <= 1e9 : true);
      expect(d.rule_a, d.coach).toBe(!!r.fixtures && r.fixtures.rate >= 0.95);
      const ok = !!r.learner && (r.learner.pct - base) * 100 - (rules - base) * 100 >= 10;
      expect(d.rule_b, d.coach).toBe(ok);
      expect(d.ships, d.coach).toBe(d.rule_a && d.rule_b && d.within_d1);
    }
    const winners = ev!.decisions.filter((d) => d.ships).sort((a, b) => (b.delta_pp ?? 0) - (a.delta_pp ?? 0));
    expect(ev!.default_coach).toBe(winners.length ? `preset:${winners[0].coach}` : 'rules');
  });
  it('the app ships the measured decision: config/models.json defaultCoach matches, and a model default is a CI preset', () => {
    const cfg = loadJson<{ defaultCoach?: string }>('config/models.json');
    expect(cfg.defaultCoach).toBe(ev!.default_coach);
    if (ev!.default_coach.startsWith('preset:')) expect(manifest.find((m) => m.id === ev!.default_coach.slice(7))?.ci).toBe(true);
  });
  it('coach_selection.md states the decision and the numbers', () => {
    const md = readFileSync(path.join(ROOT, `${DIR}/coach_selection.md`), 'utf8');
    expect(md).toContain(ev!.default_coach.replace('preset:', ''));
    for (const r of ev!.rows.filter((x) => x.fixtures)) expect(md, r.coach).toContain(`${r.fixtures!.passed}/${r.fixtures!.hints}`);
    for (const r of ev!.rows.filter((x) => x.learner)) expect(md, r.coach).toContain(`${r.learner!.score}/${r.learner!.games}`);
  });
});

// Recorded real coach replies (fixtures/coach/model_outputs.json, captured by the bench): they test
// the parser and verifier only (never stand in for model evidence). Re-checking each reply now gives
// the verdict the bench recorded, and every reply the verifier passed is shown unchanged.
describe('A16 verifier on recorded real coach replies', () => {
  const file = path.join(ROOT, 'fixtures/coach/model_outputs.json');
  const rec = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { outputs: { coach: string; id: string; level: HintLevel; raw: string; source: string }[] }).outputs : [];
  it('has recorded replies from at least three coach SLMs', () => {
    expect(new Set(rec.map((r) => r.coach)).size).toBeGreaterThanOrEqual(3);
  });
  it('re-verifying every recorded reply reproduces the bench verdict', () => {
    const byId = new Map(positions.map((p) => [p.id, p]));
    for (const r of rec) {
      const p = byId.get(r.id)!;
      const shown = settleHint(parseCoachReply(r.raw, r.level), p.fen, r.level, p.last_move ? { uci: p.last_move.uci, san: p.last_move.san } : null);
      expect(shown.source, `${r.coach} ${r.id} L${r.level}: ${r.raw}`).toBe(r.source);
      if (r.source === 'coach') expect(shown.text).toBe(parseCoachReply(r.raw, r.level)!.text);
    }
  });
});
