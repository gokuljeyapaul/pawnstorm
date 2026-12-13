// A39 — the engine update: the built-in engine plays with the search additions measured in gambit
// (G3: aspiration windows, reverse futility, futility and late move pruning, delta pruning), and
// every game records them (D10). Real network, real engine, through the arena CLI.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Board } from '../../src/game/rules';
import type { GameRecord } from '../../src/game/types';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'ext-'));

describe('A39 engine update', () => {
  it('A39 engine: plays legal moves with the recommended search additions, and records them', { timeout: 300_000 }, () => {
    const out = path.join(tmp, 'g.json');
    const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--white', 'engine:gambit:20000', '--black', 'ladder:L1', '--games', '2', '--quiet', '--json', out], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    expect(r.status, r.stderr).toBe(0);
    const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    for (const [i, g] of games.entries()) {
      const b = new Board(g.startFen);
      for (const m of g.moves) expect(b.play(m.uci), `game ${i} ply ${m.ply}`).toBeTruthy();
      const meta = (i % 2 === 0 ? g.metadata.white : g.metadata.black) as Record<string, unknown>;
      expect(meta.engine_search_ext).toMatch(/^asp\+rfp\+fut\+lmp\+delta(\+|$)/); // A40 adds seeq after these
      expect(String(meta.bot_description)).toContain('asp+rfp+fut+lmp+delta');
    }
  });
});
