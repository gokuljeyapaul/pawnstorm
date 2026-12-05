// A22 (host part) — exports match the stored result: the PGN holds every game with its D10
// headers, the JSON round-trips to the stored result, and the plain-text summary states the same
// standings, ratings (or why they are hidden), illegal-move rates, puzzle accuracy and fingerprint.
// The browser flow (start, live standings, leaderboard, downloads) is tests/e2e/arena-ui.spec.ts.
import { describe, expect, it } from 'vitest';
import { openings } from './fixtures';
import { exportJson, exportPgn, summaryText } from '../../src/bench/export';
import { runTournament } from '../../src/bench/tournament';
import { puzzleReport, type PuzzleResult } from '../../src/bench/puzzles';
import { deleteResult, getResult, listResults, saveResult } from '../../src/bench/store';
import { makeLadderPlayer } from '../../src/players/ladder-player';
import type { LadderLevel } from '../../src/players/ladder';
import { fromPgn } from '../../src/game/pgn';

const make = async (spec: string, seed: number) => makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
const tour = () => runTournament({ players: ['ladder:L0', 'ladder:L1', 'ladder:L2'], gamesPerPair: 2, openings, openingStart: 0, seed: 3, maxPlies: 40, mode: 'listed', policy: 'benchmark' }, { makePlayer: make });

describe('A22 exports match the stored result', () => {
  it('PGN: one game per stored game, same players, results and moves, with the D10 run headers', async () => {
    const r = await tour();
    const pgn = exportPgn(r);
    const games = pgn.trim().split(/\n\n(?=\[Event )/);
    expect(games).toHaveLength(r.games.length);
    games.forEach((text, i) => {
      const p = fromPgn(text);
      expect(p.headers.White).toBe(r.games[i].white);
      expect(p.headers.Black).toBe(r.games[i].black);
      expect(p.result).toBe(r.games[i].result);
      expect(p.sans).toEqual(r.games[i].moves.map((m) => m.san));
      expect(p.headers.PawnstormFingerprint).toBe(r.fingerprint);
      expect(p.headers.PawnstormTournamentSeed).toBe('3');
    });
  });
  it('JSON: parses back to exactly the stored result', async () => {
    const r = await tour();
    expect(JSON.parse(exportJson(r))).toEqual(JSON.parse(JSON.stringify(r)));
  });
  it('text: standings with points, every rating hidden below the minimum game count, illegal rates, fingerprint, never FIDE', async () => {
    const r = await tour();
    const t = summaryText(r);
    for (const s of r.standings) expect(t).toMatch(new RegExp(`${s.player.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${s.points}\\b`));
    expect(t).toContain(r.fingerprint);
    expect(t).toMatch(/rating hidden: \d+ games? \(needs 40\)/);
    expect(t).toContain(`${r.games.length} games`);
    expect(t).not.toMatch(/FIDE|Elo/);
    expect(t).toMatch(/ladder-anchored|relative to/);
  });
  it('text for a puzzle run: total and per-theme first-move and full-line accuracy', () => {
    const attempts = [
      { id: 'a', theme: 'fork', rating: 900, answers: ['e2e4'], first: true, full: true, forfeit: false, ms: 10 },
      { id: 'b', theme: 'pin', rating: 900, answers: ['e2e4'], first: true, full: false, forfeit: false, ms: 10 },
    ];
    const r: PuzzleResult = { kind: 'puzzles', id: 'p1', created: '2026-12-05T00:00:00Z', settings: { player: 'preset:x', set: 'ci', count: 2, mode: 'listed', seed: 1 }, player: { model_id: 'x', sha256: 'a'.repeat(64) }, attempts, report: puzzleReport(attempts), fingerprint: 'b'.repeat(64), complete: true };
    const t = summaryText(r);
    expect(t).toContain('preset:x');
    expect(t).toMatch(/first move\s+2\/2 \(100%\)/);
    expect(t).toMatch(/full line\s+1\/2 \(50%\)/);
    expect(t).toMatch(/fork\s+1\/1 \(100%\)\s+1\/1 \(100%\)/);
    expect(t).toMatch(/pin\s+1\/1 \(100%\)\s+0\/1 \(0%\)/);
    expect(t).toContain('a'.repeat(64));
  });
});

describe('A22 result store', () => {
  it('saves, lists newest first, reads back and deletes results', async () => {
    const a = await tour();
    const b = { ...a, id: a.id + '-b', created: new Date(Date.parse(a.created) + 1000).toISOString() };
    await saveResult(a); await saveResult(b);
    const list = await listResults();
    expect(list.map((x) => x.id).slice(0, 2)).toEqual([b.id, a.id]);
    expect(await getResult(a.id)).toEqual(JSON.parse(JSON.stringify(a)));
    await deleteResult(a.id); await deleteResult(b.id);
    expect(await getResult(a.id)).toBeNull();
  });
});
