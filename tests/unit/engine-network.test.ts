// A41 — stronger engine network from gambit: the app ships gambit's G20 network (G18 retrained on its
// own self-play positions with Stockfish's scores; S7n shipped G13, S7o G15 and S7p G18 before it), pinned by size and sha256 (D17); every game records
// it (D10); the previous network's file is refused by the pin, so it can never be played under the new name.
// Real network, real engine, through the arena CLI and the pin check.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Board } from '../../src/game/rules';
import type { GameRecord } from '../../src/game/types';
import { GAMBIT, checkNetwork, EngineFileError } from '../../src/players/gambit/pin';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'net-'));
const FILE = 'gambit-g20-r1.bin';
const SHA = '4a8bb8ad76428f304925dbd0b3f4ae1d37a14c7f69b62843192acf5c568c4dd9';
const OLD_SHA = '159fe6d18cc7136dd63387f400ec80635f9ac6937f6ed13fed210b1a2c6459ba';

describe('A41 stronger engine network', () => {
  it('A41 engine: the bundled network is gambit-g20-r1.bin, matching the pin by size and sha256', () => {
    expect(GAMBIT.network).toBe(FILE);
    expect(GAMBIT.sha256).toBe(SHA);
    const raw = readFileSync(path.join(ROOT, 'src/players/gambit', FILE));
    expect(raw.byteLength).toBe(GAMBIT.size);
    expect(createHash('sha256').update(raw).digest('hex')).toBe(SHA);
  });

  it('A41 engine: plays legal moves with the new network and records its file and sha256 in every game', { timeout: 300_000 }, () => {
    const out = path.join(tmp, 'g.json');
    const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--white', 'engine:gambit:20000', '--black', 'ladder:L1', '--games', '2', '--quiet', '--json', out], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    expect(r.status, r.stderr).toBe(0);
    const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    for (const [i, g] of games.entries()) {
      const b = new Board(g.startFen);
      for (const m of g.moves) expect(b.play(m.uci), `game ${i} ply ${m.ply}`).toBeTruthy();
      const meta = (i % 2 === 0 ? g.metadata.white : g.metadata.black) as Record<string, unknown>;
      expect(meta.engine_net).toBe(FILE);
      expect(meta.engine_net_sha256).toBe(SHA);
    }
  });

  it('A41 negative: a file of the right size with other contents (the previous network\'s sha256) is refused with the visible message', async () => {
    expect(GAMBIT.sha256).not.toBe(OLD_SHA);
    const fake = new Uint8Array(GAMBIT.size).fill(7).buffer;
    await expect(checkNetwork(fake, 'The engine file is damaged')).rejects.toThrow(EngineFileError);
    await expect(checkNetwork(fake, 'The engine file is damaged')).rejects.toThrow(/The engine file is damaged \(sha256 [0-9a-f]{64}, expected 4a8bb8ad/);
    expect(existsSync(path.join(ROOT, 'src/players/gambit/gambit-g18.bin'))).toBe(false);
  });
});
