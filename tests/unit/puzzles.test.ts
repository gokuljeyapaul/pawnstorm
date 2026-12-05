// A21 — puzzles: the fixed Lichess (CC0) subset is well formed and sourced; first-move and
// full-line scoring matches the gold answers from an independent oracle (tools/gen_puzzles.py,
// python-chess); a player is walked through each line and its accuracy is reported per theme.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, loadJson } from './fixtures';
import { parsePuzzles, puzzleReport, runPuzzles, scorePuzzle, solvePuzzle, type Puzzle } from '../../src/bench/puzzles';
import { Board } from '../../src/game/rules';
import type { Player, TurnContext } from '../../src/players/types';

const puzzles = parsePuzzles(readFileSync(path.join(ROOT, 'fixtures/puzzles.jsonl'), 'utf8'));
const source = loadJson<{ license: string; revision: string; file_sha256: string; count: number; ci_count: number; themes: string[]; source: string }>('fixtures/puzzles/source.json');
const gold = loadJson<{ cases: { puzzle: string; case: string; answers: string[]; expected: { first: boolean; full: boolean } }[] }>('fixtures/puzzles/scoring.json').cases;
const byId = new Map(puzzles.map((p) => [p.id, p]));

/** a player that answers from a script of UCI moves (one per turn), or forfeits when it runs out */
function scripted(answers: string[]): Player & { seen: TurnContext[] } {
  let i = 0;
  const seen: TurnContext[] = [];
  return {
    id: 'model:scripted', kind: 'model', seen,
    async propose(ctx) {
      seen.push(ctx);
      const u = answers[i++];
      const m = ctx.legal.find((x) => x.uci === u);
      return m ? { san: m.san, latencyMs: 5 } : { san: '', forfeit: true, attempts: [] };
    },
    metadata: () => ({ model_id: 'scripted' }),
  };
}
const solution = (p: Puzzle) => p.moves.filter((_, i) => i % 2 === 1);

describe('A21 puzzle fixtures: a fixed, sourced Lichess subset', () => {
  it('has >= 300 puzzles, the CI subset is small, every theme is covered', () => {
    expect(puzzles.length).toBeGreaterThanOrEqual(300);
    expect(puzzles.length).toBe(source.count);
    const ci = puzzles.filter((p) => p.ci);
    expect(ci.length).toBe(source.ci_count);
    expect(ci.length).toBeLessThanOrEqual(20);
    for (const t of source.themes) {
      expect(puzzles.filter((p) => p.theme === t).length, t).toBeGreaterThanOrEqual(20);
      expect(ci.some((p) => p.theme === t), `ci ${t}`).toBe(true);
    }
  });
  it('records its source: CC0, pinned revision and file hash', () => {
    expect(source.license).toBe('CC0-1.0');
    expect(source.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(source.file_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(source.source).toContain('Lichess');
  });
  it('every puzzle line is legal from its FEN and each puzzle has a rating and themes', () => {
    for (const p of puzzles) {
      const b = new Board(p.fen);
      for (const u of p.moves) expect(b.play(u), `${p.id} ${u}`).not.toBeNull();
      expect(p.moves.length % 2, p.id).toBe(0);
      expect(p.rating).toBeGreaterThan(0);
      expect(p.themes).toContain(p.theme);
    }
  });
});

describe('A21 scoring matches the gold answers', () => {
  it(`all ${gold.length} gold cases (solution, wrong first, wrong second, first only, no answer, illegal, alternative mate)`, () => {
    expect(new Set(gold.map((c) => c.case))).toEqual(new Set(['solution', 'wrong_first', 'wrong_second', 'first_only', 'no_answer', 'illegal_first', 'alternative_mate']));
    for (const c of gold) expect(scorePuzzle(byId.get(c.puzzle)!, c.answers), `${c.puzzle} ${c.case} ${c.answers.join(' ')}`).toEqual(c.expected);
  });
  it('the solution scores full on every puzzle', () => {
    for (const p of puzzles) expect(scorePuzzle(p, solution(p)), p.id).toEqual({ first: true, full: true });
  });
});

describe('A21 a player is walked through each puzzle line', () => {
  const p = puzzles.find((x) => x.moves.length >= 4)!;
  it('the player sees the position after the opponent\'s setting move, then after each reply', async () => {
    const pl = scripted(solution(p));
    const a = await solvePuzzle(p, pl);
    expect(a).toMatchObject({ id: p.id, first: true, full: true, forfeit: false });
    expect(a.answers).toEqual(solution(p));
    const b = new Board(p.fen); b.play(p.moves[0]);
    expect(pl.seen[0].fen).toBe(b.fen());
    expect(pl.seen).toHaveLength(solution(p).length);
  });
  it('a wrong move ends the line: first wrong means neither score, later wrong means first only', async () => {
    const b = new Board(p.fen); b.play(p.moves[0]);
    const wrong = b.legal().map((m) => m.uci).find((u) => scorePuzzle(p, [u]).first === false)!;
    const a1 = await solvePuzzle(p, scripted([wrong]));
    expect(a1).toMatchObject({ first: false, full: false, answers: [wrong] });
    const b2 = new Board(p.fen); for (const u of p.moves.slice(0, 3)) b2.play(u);
    const wrong2 = b2.legal().map((m) => m.uci).find((u) => !scorePuzzle(p, [p.moves[1], u]).full)!;
    const a2 = await solvePuzzle(p, scripted([p.moves[1], wrong2, ...solution(p).slice(2)]));
    expect(a2).toMatchObject({ first: true, full: false, answers: [p.moves[1], wrong2] });
  });
  it('a forfeit (no legal move after retries) scores nothing and is recorded', async () => {
    const a = await solvePuzzle(p, scripted([]));
    expect(a).toMatchObject({ first: false, full: false, forfeit: true, answers: [] });
  });
});

describe('A21 accuracy per theme', () => {
  it('counts first-move and full-line accuracy in total and per theme', () => {
    const at = [
      { id: '1', theme: 'fork', rating: 1000, answers: [], first: true, full: true, forfeit: false, ms: 1 },
      { id: '2', theme: 'fork', rating: 1000, answers: [], first: true, full: false, forfeit: false, ms: 1 },
      { id: '3', theme: 'pin', rating: 1000, answers: [], first: false, full: false, forfeit: true, ms: 1 },
      { id: '4', theme: 'pin', rating: 1000, answers: [], first: false, full: false, forfeit: false, ms: 1 },
    ];
    const r = puzzleReport(at);
    expect(r.total).toEqual({ n: 4, first: 2, full: 1, firstRate: 0.5, fullRate: 0.25 });
    expect(r.byTheme.fork).toEqual({ n: 2, first: 2, full: 1, firstRate: 1, fullRate: 0.5 });
    expect(r.byTheme.pin).toEqual({ n: 2, first: 0, full: 0, firstRate: 0, fullRate: 0 });
  });
  it('a run over the CI subset with a perfect scripted solver scores 100% in every theme, with a fingerprint', async () => {
    const ci = puzzles.filter((x) => x.ci);
    const queue = new Map(ci.map((x) => [x.id, solution(x)]));
    const solverFor = (id: string): Player => ({
      id: 'model:oracle', kind: 'model',
      async propose(ctx) { const u = queue.get(id)!.shift()!; return { san: ctx.legal.find((m) => m.uci === u)!.san }; },
      metadata: () => ({ model_id: 'oracle' }),
    });
    const r = await runPuzzles('ci', ci, 'model:oracle', async (_seed, pz) => solverFor(pz.id), { seed: 1, mode: 'listed' });
    expect(r.complete).toBe(true);
    expect(r.attempts).toHaveLength(ci.length);
    expect(r.report.total.firstRate).toBe(1);
    expect(r.report.total.fullRate).toBe(1);
    for (const t of Object.values(r.report.byTheme)) expect(t.fullRate).toBe(1);
    expect(r.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(r.settings).toMatchObject({ set: 'ci', count: ci.length, player: 'model:oracle' });
  });
  it('a stopped run resumes where it stopped and gives the same result and fingerprint', async () => {
    const list = puzzles.filter((x) => x.ci);
    const solverFor = (pz: Puzzle): Player => { const q = solution(pz); return { id: 'model:oracle', kind: 'model', async propose(ctx) { const u = q.shift()!; return { san: ctx.legal.find((m) => m.uci === u)!.san }; }, metadata: () => ({ model_id: 'oracle' }) }; };
    const whole = await runPuzzles('ci', list, 'model:oracle', async (_s, pz) => solverFor(pz), { seed: 1 });
    let part = await runPuzzles('ci', list, 'model:oracle', async (_s, pz) => solverFor(pz), { seed: 1, max: 7 });
    expect(part.complete).toBe(false);
    while (!part.complete) part = await runPuzzles('ci', list, 'model:oracle', async (_s, pz) => solverFor(pz), { seed: 1, max: 7, resume: part });
    expect(part.attempts.map((a) => a.answers)).toEqual(whole.attempts.map((a) => a.answers));
    expect(part.fingerprint).toBe(whole.fingerprint);
  });
});
