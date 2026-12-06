// The app's game session (play and watch) with stand-in players: the rules of undo, resign, draw
// offers, refused human moves and pause/step. The real-model flows are in tests/e2e/play|watch.
import { describe, it, expect } from 'vitest';
import { Session, type Seat } from '../../src/app/session';
import type { Player } from '../../src/players/types';
import { makeLadderPlayer } from '../../src/players/ladder-player';

(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ = 'test';
const human: Seat = { kind: 'human' };
const bot = (p: Player): Seat => ({ kind: 'player', player: p });
const first: Player = { id: 'first', kind: 'model', metadata: () => ({}), propose: async (c) => ({ san: c.legal[0].san, reason: 'first legal move' }) };
const tick = () => new Promise((r) => setTimeout(r, 0));
async function until(f: () => boolean) { for (let i = 0; i < 200 && !f(); i++) await tick(); expect(f()).toBe(true); }

describe('app session', () => {
  it('refuses an illegal human move without changing the board, then plays the reply to a legal one', async () => {
    const s = new Session({ white: human, black: bot(first) });
    void s.run();
    await until(() => s.status === 'human');
    const before = s.board.fen();
    expect(s.submit('e2e5')).toBe(false);
    expect(s.lastNotice?.kind).toBe('illegal');
    expect(s.board.fen()).toBe(before);
    expect(s.submit('e4')).toBe(true);
    await until(() => s.moves.length === 2 && s.status === 'human');
    expect(s.moves[1].reason).toBe('first legal move');
  });

  it('undo takes back the human move and the reply', async () => {
    const s = new Session({ white: human, black: bot(first) });
    void s.run();
    await until(() => s.status === 'human');
    s.submit('d2d4');
    await until(() => s.moves.length === 2 && s.status === 'human');
    expect(s.canUndo()).toBe(true);
    s.undo();
    expect(s.moves).toHaveLength(0);
    expect(s.board.fen()).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(s.status).toBe('human');
    expect(s.submit('e4')).toBe(true); // the game goes on from the restored position
    await until(() => s.moves.length === 2);
  });

  it('the model declines a draw when material is level or it is ahead, and accepts when it is behind', async () => {
    const level = new Session({ white: human, black: bot(first) });
    void level.run();
    await until(() => level.status === 'human');
    expect(level.offerDraw()).toBe(false);
    expect(level.lastNotice?.kind).toBe('draw_declined');
    // black (the model) has no queen
    const behind = new Session({ white: human, black: bot(first), startFen: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' });
    void behind.run();
    await until(() => behind.status === 'human');
    expect(behind.offerDraw()).toBe(true);
    expect([behind.result, behind.termination]).toEqual(['1/2-1/2', 'draw_agreed']);
  });

  it('resigning ends the game for the other side', async () => {
    const s = new Session({ white: bot(first), black: human });
    void s.run();
    await until(() => s.status === 'human');
    s.resign();
    expect([s.result, s.termination, s.status]).toEqual(['1-0', 'resignation', 'over']);
  });

  it('announces the ending reached by a human move (checkmate)', async () => {
    const s = new Session({ white: human, black: bot(first), startFen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1' });
    const done = s.run();
    await until(() => s.status === 'human');
    s.submit('a1a8');
    await done;
    expect([s.result, s.termination]).toEqual(['1-0', 'checkmate']);
  });

  it('watch: pause holds the game, step plays exactly one move, play resumes', async () => {
    const s = new Session({ white: bot(makeLadderPlayer('L0', 1)), black: bot(makeLadderPlayer('L0', 2)), speed: 'fast' });
    s.pause();
    void s.run();
    await until(() => s.status === 'paused');
    for (let i = 0; i < 20; i++) await tick();
    expect(s.moves).toHaveLength(0);
    s.step();
    await until(() => s.moves.length === 1 && s.status === 'paused');
    for (let i = 0; i < 20; i++) await tick();
    expect(s.moves).toHaveLength(1);
    s.play();
    await until(() => s.moves.length >= 5);
    s.stop();
  });

  it('preset moves are recorded as the opening and cannot be undone', async () => {
    const s = new Session({ white: bot(first), black: human, moves: ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1'] });
    void s.run();
    await until(() => s.status === 'human');
    expect(s.canUndo()).toBe(false);
    s.submit('f6g8');
    await until(() => s.over);
    expect(s.termination).toBe('threefold_repetition');
  });

  it('a model whose runtime fails (a server that went away) stops the game with a message; no move is made up', async () => {
    const broken: Player = { id: 'broken', kind: 'model', metadata: () => ({}), propose: async () => { throw new Error("Can't reach the model server at http://127.0.0.1:9/v1: Failed to fetch"); } };
    const s = new Session({ white: human, black: bot(broken) });
    const done = s.run();
    await until(() => s.status === 'human');
    s.submit('e4');
    await done;
    expect(s.status).toBe('error');
    expect(s.lastNotice).toEqual({ kind: 'model_error', detail: "Can't reach the model server at http://127.0.0.1:9/v1: Failed to fetch" });
    expect(s.moves).toHaveLength(1);
    expect(s.over).toBe(false);
  });

  it('A10 pacing: in a game against you, the computer reply waits at least minReplyMs, so you can see your own move land first', async () => {
    const s = new Session({ white: human, black: bot(first), minReplyMs: 600 });
    void s.run();
    await until(() => s.status === 'human');
    const t0 = Date.now();
    expect(s.submit('e2e4')).toBe(true);
    for (let i = 0; i < 50 && s.moves.length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    expect(s.moves).toHaveLength(2);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(580);
    s.stop();
  });

  it('A10 pacing: without minReplyMs the reply is not delayed (the bench and stand-ins stay fast)', async () => {
    const s = new Session({ white: human, black: bot(first) });
    void s.run();
    await until(() => s.status === 'human');
    const t0 = Date.now();
    s.submit('e2e4');
    await until(() => s.moves.length === 2);
    expect(Date.now() - t0).toBeLessThan(300);
    s.stop();
  });
});
