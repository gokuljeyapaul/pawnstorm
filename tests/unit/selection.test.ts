// A05 — player selection evidence: every candidate within D1 and the ladder played under D10
// rules; results, ratings with CIs, illegal-move rates, latency and memory recorded; the ship
// rule applied correctly in docs/evidence/S0/model_selection.md. (The games themselves are the
// building host's `bench` run: tools/bench_select.ts.)
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadJson } from './fixtures';

const evalPath = 'docs/evidence/S0/eval/model_selection.json';
interface Side { games: number; wins: number; draws: number; losses: number; score: number | null; }
interface Cand { id: string; params_b: number; file_mb: number; vs_L0: Side; vs_L1: Side; overall: Side; illegal_before_retries: number | null; model_turns: number; latency_ms_p50: number; latency_ms_p95: number; peak_rss_mb: number; threads: number; meets_ship_rule: boolean; }
interface Sel { candidates: Cand[]; ratings: { player: string; games: number; rating: number | null; ci95: [number, number] | null; shown: boolean }[]; default_opponent: string; rules: { max_plies: number; move_mode: string; temperature: number } }
const manifest = loadJson<{ models: { id: string; params_b: number; size: number }[] }>('scripts/model_manifest.json').models;
// D1: a shipped default is <= 1B parameters AND <= 1 GB on disk; larger presets are host-bench candidates
const withinD1 = manifest.filter((x) => x.params_b <= 1.0 && x.size <= 1e9);

describe('A05 player selection by measurement', () => {
  it('the bench evaluation is committed', () => { expect(existsSync(path.join(ROOT, evalPath)), evalPath).toBe(true); });
  const sel = existsSync(path.join(ROOT, evalPath)) ? loadJson<Sel>(evalPath) : null;
  it('every manifest candidate within D1 played >= 40 games vs L0 and some vs L1 under D10 rules', () => {
    expect(sel).not.toBeNull();
    expect(sel!.rules).toMatchObject({ max_plies: 200, move_mode: 'listed', temperature: 0 });
    expect(withinD1.length).toBeGreaterThanOrEqual(3);
    for (const m of withinD1) {
      const c = sel!.candidates.find((x) => x.id === m.id);
      expect(c, m.id).toBeDefined();
      expect(c!.vs_L0.games).toBeGreaterThanOrEqual(40);
      expect(c!.vs_L1.games).toBeGreaterThanOrEqual(10);
      expect(c!.vs_L0.wins + c!.vs_L0.draws + c!.vs_L0.losses).toBe(c!.vs_L0.games);
    }
  });
  it('illegal-move rate, latency, memory and threads are recorded for every candidate', () => {
    for (const c of sel!.candidates) {
      expect(c.model_turns).toBeGreaterThan(0);
      expect(c.illegal_before_retries).toBeGreaterThanOrEqual(0);
      expect(c.latency_ms_p50).toBeGreaterThan(0);
      expect(c.latency_ms_p95).toBeGreaterThanOrEqual(c.latency_ms_p50);
      expect(c.peak_rss_mb).toBeGreaterThan(0);
      expect(c.threads).toBeGreaterThanOrEqual(1);
    }
  });
  it('ratings carry 95% CIs and the L0 anchor; shown only with >= 40 games', () => {
    const l0 = sel!.ratings.find((r) => r.player === 'ladder:L0');
    expect(l0?.rating).toBe(0);
    for (const r of sel!.ratings) {
      if (r.shown && r.rating !== null && r.player !== 'ladder:L0') { expect(r.ci95).not.toBeNull(); expect(r.ci95![0]).toBeLessThanOrEqual(r.rating); expect(r.ci95![1]).toBeGreaterThanOrEqual(r.rating); }
      if (r.games < 40) expect(r.shown).toBe(false);
    }
  });
  it('the ship rule is applied exactly (score vs L0 >= 60%, illegal before retries <= 10%, else L1)', () => {
    for (const c of sel!.candidates) expect(c.meets_ship_rule, c.id).toBe(withinD1.some((m) => m.id === c.id) && c.vs_L0.games >= 40 && (c.vs_L0.score ?? 0) >= 0.6 && (c.illegal_before_retries ?? 1) <= 0.1);
    const eligible = sel!.candidates.filter((c) => c.meets_ship_rule).sort((a, b) => (b.overall.score ?? 0) - (a.overall.score ?? 0));
    expect(sel!.default_opponent).toBe(eligible.length ? `preset:${eligible[0].id}` : 'ladder:L1');
  });
  it('model_selection.md states the same decision and links the sample PGNs', () => {
    const md = readFileSync(path.join(ROOT, 'docs/evidence/S0/model_selection.md'), 'utf8');
    expect(md).toContain(sel!.default_opponent.replace('preset:', ''));
    expect(md).toMatch(/pgn\//);
    for (const c of sel!.candidates) expect(existsSync(path.join(ROOT, `docs/evidence/S0/pgn/${c.id}.pgn`)), c.id).toBe(true);
  });
});
