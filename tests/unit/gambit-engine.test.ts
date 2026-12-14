// A34 — the built-in gambit engine: its network ships with the app, pinned by sha256 and checked
// before use; it plays only legal moves, beats ladder L3, records what played (D10), and a damaged
// or cut-short network is refused with a clear message instead of playing. Real network, real
// engine code, through the arena CLI (the same player the app uses).
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Board } from '../../src/game/rules';
import type { GameRecord } from '../../src/game/types';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'gambit-'));
const PINNED = '2b118431772f9fae3e21a936a8291e7a6846d4ac12480fd36504ae98b414df5f';

function arena(args: string[], env: Record<string, string> = {}) {
  return spawnSync('npm', ['run', '-s', 'arena', '--', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 900_000, env: { ...process.env, ...env } });
}

describe('A34 built-in engine', () => {
  it('A34 engine: plays only legal moves and scores at least 3 of 4 against ladder L3, recording its network and settings', { timeout: 900_000 }, () => {
    const out = path.join(tmp, 'games.json');
    const r = arena(['--white', 'engine:gambit:50000', '--black', 'ladder:L3', '--games', '4', '--quiet', '--json', out]);
    expect(r.stderr + r.stdout).not.toMatch(/unknown seat/);
    expect(r.status).toBe(0);
    const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    expect(games).toHaveLength(4);
    let points = 0;
    for (const [i, g] of games.entries()) {
      const engineWhite = i % 2 === 0;
      const b = new Board(g.startFen);
      for (const m of g.moves) expect(b.play(m.uci), `game ${i} ply ${m.ply} ${m.uci}`).toBeTruthy();
      points += g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === engineWhite ? 1 : 0;
      const meta = (engineWhite ? g.metadata.white : g.metadata.black) as Record<string, unknown>;
      expect(meta.engine_net_sha256).toBe(PINNED);
      expect(meta.engine_nodes).toBe(50000);
      expect(meta.engine_threads).toBe(1);
      expect(meta.engine_search).toBe('S4');
    }
    expect(points).toBeGreaterThanOrEqual(3);
  });

  it('A34 engine: a damaged network file is refused with a clear message, and no game is played', () => {
    const net = readFileSync(path.join(ROOT, 'src/players/gambit/gambit-g15-xxl.bin'));
    const bad = Buffer.from(net); bad[5000] ^= 0xff;
    const badPath = path.join(tmp, 'bad.bin'); writeFileSync(badPath, bad);
    const r = arena(['--white', 'engine:gambit', '--black', 'ladder:L1', '--games', '1'], { PAWNSTORM_ENGINE_NET: badPath });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/engine's network file is damaged/);
    expect(r.stdout).not.toMatch(/=== Game/);
  });

  it('A34 engine: a cut-short network file is refused before any move', () => {
    const net = readFileSync(path.join(ROOT, 'src/players/gambit/gambit-g15-xxl.bin'));
    const shortPath = path.join(tmp, 'short.bin'); writeFileSync(shortPath, net.subarray(0, 4096));
    const r = arena(['--white', 'engine:gambit', '--black', 'ladder:L1', '--games', '1'], { PAWNSTORM_ENGINE_NET: shortPath });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/engine's network file is damaged/);
  });
});
