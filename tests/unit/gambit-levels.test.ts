// A36 — engine levels (owner request, 2026-12-12): the built-in engine plays at four levels. easy,
// medium and strong search a fixed number of positions per move (repeatable, for the arena); max
// thinks for a fixed time per move on several threads (stronger, not exactly repeatable). Real
// network, real engine code, through the arena CLI (the same player the app uses).
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import path from 'node:path';
import type { GameRecord } from '../../src/game/types';
import { Board as EngineBoard, Search4, Weights, WasmNet } from '../../src/players/gambit/fast-engine';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'gambit-levels-'));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function arena(args: string[]) {
  return spawnSync('npm', ['run', '-s', 'arena', '--', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 1_500_000 });
}
const meta = (g: GameRecord, white: boolean) => (white ? g.metadata.white : g.metadata.black) as Record<string, unknown>;
const points = (games: GameRecord[], firstWhite: boolean) => games.reduce((a, g, i) => {
  const white = (i % 2 === 0) === firstWhite;
  return a + (g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === white ? 1 : 0);
}, 0);

describe('A36 engine levels', () => {
  it('A36 levels: strong beats easy, and each game records its level and budget', { timeout: 1_500_000 }, () => {
    const out = path.join(tmp, 'strong-easy.json');
    const r = arena(['--white', 'engine:gambit:strong', '--black', 'engine:gambit:easy', '--games', '2', '--quiet', '--json', out]);
    expect(r.stderr + r.stdout).not.toMatch(/unknown seat/);
    expect(r.status).toBe(0);
    const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    expect(points(games, true)).toBeGreaterThanOrEqual(1.5);
    const strong = meta(games[0], true); const easy = meta(games[0], false);
    expect(strong).toMatchObject({ engine_level: 'strong', engine_nodes: 300000, engine_threads: 1 });
    expect(easy).toMatchObject({ engine_level: 'easy', engine_nodes: 1000, engine_threads: 1 });
    expect(strong.engine_time_ms ?? null).toBeNull();
  });

  it('A36 levels: max thinks for its time budget on several threads and records both', { timeout: 1_500_000 }, () => {
    const out = path.join(tmp, 'max.json');
    const r = arena(['--white', 'engine:gambit:max', '--black', 'ladder:L3', '--games', '1', '--max-plies', '16', '--quiet', '--json', out]);
    expect(r.status, r.stderr).toBe(0);
    const [g] = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    const m = meta(g, true);
    const threads = Math.max(1, Math.min(4, availableParallelism() - 1));
    expect(m).toMatchObject({ engine_level: 'max', engine_time_ms: 2000, engine_threads: threads });
    const mine = g.moves.filter((x) => x.by === 'white');
    expect(mine.length).toBeGreaterThanOrEqual(4);
    for (const x of mine) expect(x.latencyMs ?? 0).toBeLessThan(4000); // about 2 s a move, never far over
  });

  it('A36 levels: a time budget stops the search on time, after at least one full depth', async () => {
    const raw = readFileSync(path.join(ROOT, 'src/players/gambit/gambit-g15-xxl.bin'));
    const w = new Weights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const wn = await WasmNet.create(w);
    const s = new Search4((b) => b.cp(), 1e12);
    s.setTimeBudget(300);
    const t0 = performance.now();
    const r = s.best(new EngineBoard(START, w, wn));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1200);
    expect(r.depth).toBeGreaterThanOrEqual(2);
  });
});
