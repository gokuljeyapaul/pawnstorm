// A40 — gambit's engine speed-up and safer captures: with the same pinned network, the built-in engine
// skips captures that lose material in its capture search (static exchange evaluation, gambit G7) and
// records it in every game (D10); the speed-up (gambit G6) leaves play unchanged at an equal number of
// positions searched. Real network, real engine, through the arena CLI and the engine core.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Board } from '../../src/game/rules';
import type { GameRecord } from '../../src/game/types';
import { Board as EngineBoard, Search4, WasmNet, Weights } from '../../src/players/gambit/fast-engine';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'see-'));
const ALL = 'asp+rfp+fut+lmp+delta+seeq';

describe('A40 engine speed-up and safer captures', () => {
  it('A40 engine: plays legal moves with static exchange evaluation in its capture search, and records the additions in full', { timeout: 300_000 }, () => {
    const out = path.join(tmp, 'g.json');
    const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--white', 'engine:gambit:20000', '--black', 'ladder:L1', '--games', '2', '--quiet', '--json', out], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    expect(r.status, r.stderr).toBe(0);
    const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
    for (const [i, g] of games.entries()) {
      const b = new Board(g.startFen);
      for (const m of g.moves) expect(b.play(m.uci), `game ${i} ply ${m.ply}`).toBeTruthy();
      const meta = (i % 2 === 0 ? g.metadata.white : g.metadata.black) as Record<string, unknown>;
      expect(meta.engine_search_ext).toBe(ALL);
      expect(String(meta.bot_description)).toContain(ALL);
    }
  });

  // The fixture was re-recorded with the current search (S7m) and gambit-g20-r1.bin on 2026-12-23; it checks that the S7m
  // engine's play is unchanged with this network. Earlier recordings used gambit-g18.bin
  // (2026-12-16), gambit-g15-xxl.bin (2026-12-14), gambit-g13-r1.bin
  // (2026-12-13) and, before the G6 speed-up, gambit-n4r2.bin (docs/evidence/S7m).
  it('A40 engine: the speed-up leaves play unchanged: same moves, depths, scores and positions searched as before it, with the earlier additions', { timeout: 120_000 }, async () => {
    const raw = readFileSync(path.join(ROOT, 'src/players/gambit/gambit-g20-r1.bin'));
    const net = new Weights(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const wasm = await WasmNet.create(net);
    const fixture = JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures/engine-same-play.json'), 'utf8')) as { searches: { fen: string; uci: string; depth: number; score: number; nodes: number }[] };
    const ext = { asp: true, rfp: true, fut: true, lmp: true, delta: true };
    for (const want of fixture.searches) {
      const s = new Search4((bd) => bd.cp(), 20000, 8, 16, { ext });
      const got = s.best(new EngineBoard(want.fen, net, wasm), undefined);
      expect({ fen: want.fen, uci: got.uci, depth: got.depth, nodes: got.nodes }).toEqual({ fen: want.fen, uci: want.uci, depth: want.depth, nodes: want.nodes });
      expect(got.score).toBeCloseTo(want.score, 6);
    }
  });
});
