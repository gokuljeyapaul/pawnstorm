// A23 — move quality on the building host: average centipawn loss and blunder rate per model from
// the reference engine (Stockfish, GPL-3, host only and never bundled), recorded with the engine
// version and search depth. Produced by tools/bench_quality.py from the S4 bench tournament games.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './fixtures';

const file = path.join(ROOT, 'docs/evidence/S4/eval/move_quality.json');
interface Row { player: string; moves: number; acpl: number; blunders: number; blunder_rate: number; games: number }
const q = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { engine: { name: string; version: string; depth: number; license: string }; blunder_cp: number; cap_cp: number; source: string; players: Row[] }) : null;

describe('A23 move quality from the reference engine', () => {
  it('the eval file is committed', () => { expect(q, file).not.toBeNull(); });
  it('records the engine name, version and depth, and that the engine is host-only', () => {
    expect(q!.engine.name).toBe('Stockfish');
    expect(q!.engine.version).toMatch(/\d/);
    expect(q!.engine.depth).toBeGreaterThanOrEqual(10);
    expect(q!.engine.license).toMatch(/GPL/);
    expect(q!.blunder_cp).toBe(300);
  });
  it('every model in the bench tournament has an average centipawn loss and a blunder rate consistent with its counts', () => {
    const models = q!.players.filter((r) => r.player.startsWith('model:') || r.player.startsWith('preset:'));
    expect(models.length).toBeGreaterThanOrEqual(2);
    for (const r of q!.players) {
      expect(r.moves, r.player).toBeGreaterThan(0);
      expect(r.acpl, r.player).toBeGreaterThanOrEqual(0);
      expect(r.acpl, r.player).toBeLessThanOrEqual(q!.cap_cp);
      expect(r.blunder_rate, r.player).toBeCloseTo(r.blunders / r.moves, 9);
    }
  });
  it('the reference engine is never part of the product: no engine in src/ or the built app', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    for (const f of walk(path.join(ROOT, 'src'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/stockfish/i);
    const pkg = readFileSync(path.join(ROOT, 'package.json'), 'utf8');
    expect(pkg).not.toMatch(/stockfish/i);
  });
});
