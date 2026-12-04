// A04 — CI smoke: the shipped default SLM plays a capped game (<= 20 plies) against L1 in headless
// Chromium through the arena CLI; every played move is legal; the record carries D10 metadata.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Board } from '../../src/game/rules';
import type { GameRecord } from '../../src/game/types';

const manifest = JSON.parse(readFileSync('scripts/model_manifest.json', 'utf8')) as { models: { id: string; sha256: string; ci: boolean }[] };
// the shipped default model (D1): config/models.json defaultOpponent, else the first CI preset
const smokeId = spawnSync('python3', ['scripts/smoke_model.py'], { encoding: 'utf8' }).stdout.trim();
const ciModel = manifest.models.find((m) => m.id === smokeId)!;
const D10_KEYS = ['model_id', 'sha256', 'quant', 'runtime', 'runtime_version', 'threads', 'temperature', 'top_p', 'seed', 'max_tokens', 'move_mode', 'prompt_profile', 'app_version', 'device'];

test(`A04 arena: preset:${ciModel.id} vs ladder:L1, capped at 20 plies, every move legal, D10 metadata`, async () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'arena-')), 'games.json');
  const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--white', `preset:${ciModel.id}`, '--black', 'ladder:L1', '--games', '1', '--max-plies', '20', '--policy', 'casual', '--seed', '1', '--json', out], { encoding: 'utf8', timeout: 35 * 60_000 });
  console.log(r.stdout.slice(-4000));
  console.log(r.stderr.slice(-2000));
  expect(r.status).toBe(0);
  const games = JSON.parse(readFileSync(out, 'utf8')) as GameRecord[];
  expect(games).toHaveLength(1);
  const g = games[0];
  expect(g.moves.length).toBeGreaterThan(0);
  expect(g.moves.length).toBeLessThanOrEqual(20);
  const b = new Board(g.startFen);
  for (const m of g.moves) {
    expect(b.legal().map((x) => x.san), `ply ${m.ply}`).toContain(m.san);
    b.play(m.san);
  }
  for (const k of D10_KEYS) expect(g.metadata.white[k], `metadata.white.${k}`).not.toBeUndefined();
  expect(g.metadata.white.sha256).toBe(ciModel.sha256);
  expect(Number(g.metadata.white.threads)).toBeGreaterThanOrEqual(1);
  const modelMoves = g.moves.filter((m) => m.by === 'white');
  for (const m of modelMoves) expect(m.attempts?.length ?? 0).toBeGreaterThanOrEqual(1);
  if (g.metadata.white.move_mode === 'constrained') {
    // the chess-token model's own evaluation is read each turn (not a fixed fallback): it changes over the game
    const values = new Set(modelMoves.map((m) => m.attempts?.[0]?.raw.match(/<v:(\d+)>/)?.[1]));
    expect(values.has(undefined), 'every model move records its value token').toBe(false);
    expect(values.size, `values read: ${[...values].join(',')}`).toBeGreaterThan(1);
  }
});
