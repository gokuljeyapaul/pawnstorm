// A39 — the arena CLI takes another opening suite (--openings-file), as gambit's 200-opening suite;
// a file with an illegal line is refused before any game.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const tmp = mkdtempSync(path.join(tmpdir(), 'openings-'));
const arena = (args: string[]) => spawnSync('npm', ['run', '-s', 'arena', '--', ...args], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });

describe('A39 arena --openings-file', () => {
  it('A39 openings: a tournament plays the openings of the given file, in order, both colours each', { timeout: 300_000 }, () => {
    const file = path.join(tmp, 'ops.json'); const out = path.join(tmp, 't.json');
    writeFileSync(file, JSON.stringify({ openings: [{ id: 'x-1', name: 'Queen pawn', moves: ['d4', 'd5', 'c4'] }, { id: 'x-2', name: 'Sicilian', moves: ['e4', 'c5'] }] }));
    const r = arena(['--tournament', '--players', 'ladder:L0,ladder:L1', '--games-per-pair', '4', '--openings-file', file, '--quiet', '--json', out]);
    expect(r.status, r.stderr).toBe(0);
    const t = JSON.parse(readFileSync(out, 'utf8')) as { games: { opening: string; moves: { san: string; by: string }[] }[] };
    expect(t.games.map((g) => g.opening)).toEqual(['x-1 Queen pawn', 'x-1 Queen pawn', 'x-2 Sicilian', 'x-2 Sicilian']);
    expect(t.games[0].moves.slice(0, 3).map((m) => m.san)).toEqual(['d4', 'd5', 'c4']);
  });
  it('A39 openings: a file with an illegal move is refused, and no game is played', () => {
    const file = path.join(tmp, 'bad.json');
    writeFileSync(file, JSON.stringify({ openings: [{ id: 'bad', name: 'Bad', moves: ['e4', 'e4'] }] }));
    const r = arena(['--tournament', '--players', 'ladder:L0,ladder:L1', '--openings-file', file]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/opening bad has an illegal move "e4"/);
    expect(r.stdout).not.toMatch(/Standings|=== Game/);
  });
  it('A39 openings: a file that is not an opening list is refused', () => {
    const file = path.join(tmp, 'empty.json'); writeFileSync(file, '{"lines": []}');
    const r = arena(['--tournament', '--players', 'ladder:L0,ladder:L1', '--openings-file', file]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/no "openings" list/);
  });
});
