// A game session for the screens (play and watch): the same rules and players as the arena, plus
// what people need — a human seat fed by taps, drags or typing, undo, resign, draw offers, and
// pause / step / speed for watching two models. The bench keeps using game/controller.ts.
import { Board } from '../game/rules';
import type { Color, GameRecord, GameResult, PlayedMove, Termination } from '../game/types';
import { material } from '../players/ladder';
import type { Player } from '../players/types';

export type Seat = { kind: 'human' } | { kind: 'player'; player: Player };
export type Status = 'idle' | 'human' | 'thinking' | 'paused' | 'over' | 'error';
export const SPEEDS = { slow: 2500, normal: 900, fast: 0 } as const;
export type Speed = keyof typeof SPEEDS;

export interface SessionOptions {
  white: Seat;
  black: Seat;
  startFen?: string;
  /** moves already played before the session starts (SAN or UCI) */
  moves?: string[];
  speed?: Speed;
  /** in a game against a person: the least time (ms) between their move and the computer's reply */
  minReplyMs?: number;
  maxPlies?: number;
  /** extra run metadata recorded with the game (for example the coach in guided mode) */
  runMeta?: Record<string, string | number | boolean>;
  onChange?: (s: Session) => void;
}

type HumanMove = { kind: 'move'; move: string } | { kind: 'stop' };

export class Session {
  readonly startFen: string;
  readonly seats: Record<Color, Seat>;
  board: Board;
  moves: PlayedMove[] = [];
  result: GameResult = '*';
  termination: Termination = 'none';
  status: Status = 'idle';
  speed: Speed;
  lastNotice: { kind: 'illegal' | 'draw_declined' | 'draw_accepted' | 'thinking'; text?: string } | { kind: 'model_error'; detail: string } | null = null;
  private readonly maxPlies: number;
  private readonly minReplyMs: number;
  private readonly runMeta: Record<string, string | number | boolean>;
  private readonly onChange: (s: Session) => void;
  private waitingHuman: ((m: HumanMove) => void) | null = null;
  private paused = false;
  private stepBudget = 0;
  private resume: (() => void) | null = null;
  private running = false;

  constructor(o: SessionOptions) {
    this.startFen = o.startFen ?? new Board().fen();
    this.seats = { w: o.white, b: o.black };
    this.speed = o.speed ?? 'normal';
    this.maxPlies = o.maxPlies ?? 400;
    this.minReplyMs = o.minReplyMs ?? 0;
    this.runMeta = o.runMeta ?? {};
    this.onChange = o.onChange ?? (() => {});
    this.board = new Board(this.startFen);
    for (const m of o.moves ?? []) {
      const fenBefore = this.board.fen();
      const mv = this.board.play(m);
      if (!mv) throw new Error(`preset move ${m} is not legal`);
      this.moves.push({ ply: this.moves.length + 1, san: mv.san, uci: mv.uci, fenBefore, by: 'opening' });
    }
  }

  get turn(): Color { return this.board.turn(); }
  get humanColor(): Color | null { return this.seats.w.kind === 'human' ? 'w' : this.seats.b.kind === 'human' ? 'b' : null; }
  get isHumanGame(): boolean { return this.humanColor !== null; }
  get over(): boolean { return this.status === 'over'; }

  /** Runs the game until it ends; safe to call once. */
  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    for (;;) {
      if (this.checkEnd()) break;
      const side = this.turn;
      const seat = this.seats[side];
      if (seat.kind === 'human') {
        this.set('human');
        const m = await new Promise<HumanMove>((r) => { this.waitingHuman = r; });
        this.waitingHuman = null;
        if (m.kind === 'stop') break;
        continue; // the move was applied by submit(); undo may also have changed the position
      }
      if (!this.isHumanGame) await this.gate();
      if (this.over) break;
      this.set('thinking');
      const thinkStart = Date.now();
      const fenBefore = this.board.fen();
      let p: Awaited<ReturnType<Player['propose']>>;
      try {
        p = await seat.player.propose({
          fen: fenBefore, history: this.board.history(), legal: this.board.legal(), ply: this.moves.length + 1,
          uciHistory: this.moves.map((x) => x.uci), repetitions: this.repetitions(fenBefore),
        });
      } catch (e) {
        // the model could not answer at all (a server that went away, a runtime that failed):
        // stop with the reason; never invent a move for it
        if (this.over) break;
        this.lastNotice = { kind: 'model_error', detail: String((e as Error)?.message ?? e) };
        this.set('error');
        break;
      }
      if (this.over) break; // resigned or stopped while the model was thinking
      if (this.isHumanGame && this.minReplyMs > 0) {
        const wait = this.minReplyMs - (Date.now() - thinkStart);
        if (wait > 0) await sleep(wait);
        if (this.over) break;
      }
      if (p.forfeit) { this.finish(side === 'w' ? '0-1' : '1-0', 'forfeit_illegal'); break; }
      const mv = this.board.play(p.san);
      if (!mv) { this.finish(side === 'w' ? '0-1' : '1-0', 'forfeit_illegal'); break; }
      this.moves.push({ ply: this.moves.length + 1, san: mv.san, uci: mv.uci, fenBefore, by: side === 'w' ? 'white' : 'black', reason: p.reason, flagged: p.flagged || undefined, attempts: p.attempts, latencyMs: p.latencyMs });
      this.onChange(this);
      if (!this.isHumanGame && SPEEDS[this.speed] > 0) await sleep(SPEEDS[this.speed]);
    }
    this.running = false;
  }

  /** A human move (SAN or UCI). Returns false and leaves the board unchanged if it is not legal now. */
  submit(move: string): boolean {
    if (this.status !== 'human' || !this.waitingHuman) return false;
    const fenBefore = this.board.fen();
    const mv = this.board.play(move);
    if (!mv) { this.lastNotice = { kind: 'illegal' }; this.onChange(this); return false; }
    this.lastNotice = null;
    this.moves.push({ ply: this.moves.length + 1, san: mv.san, uci: mv.uci, fenBefore, by: this.turn === 'b' ? 'white' : 'black' });
    this.waitingHuman({ kind: 'move', move: mv.uci });
    return true;
  }

  /** Takes back the human's last move and the reply to it (only on the human's turn). */
  canUndo(): boolean {
    const human = this.humanColor;
    return this.status === 'human' && human !== null && this.moves.some((m) => m.by === (human === 'w' ? 'white' : 'black'));
  }
  undo(): void {
    if (!this.canUndo()) return;
    const humanBy = this.humanColor === 'w' ? 'white' : 'black';
    while (this.moves.length && this.moves[this.moves.length - 1].by !== 'opening') {
      const m = this.moves.pop()!;
      if (m.by === humanBy) break;
    }
    this.board = new Board(this.startFen);
    for (const m of this.moves) this.board.play(m.uci);
    this.lastNotice = null;
    this.onChange(this);
  }

  resign(): void {
    const human = this.humanColor;
    if (human === null || this.over) return;
    this.finish(human === 'w' ? '0-1' : '1-0', 'resignation');
    this.waitingHuman?.({ kind: 'stop' });
  }

  /** The model accepts a draw only when it is behind on material (a fixed, documented rule). */
  offerDraw(): boolean {
    const human = this.humanColor;
    if (human === null || this.over) return false;
    const whiteAhead = material(this.board.fen());
    const modelAhead = human === 'w' ? -whiteAhead : whiteAhead;
    if (modelAhead < 0) {
      this.lastNotice = { kind: 'draw_accepted' };
      this.finish('1/2-1/2', 'draw_agreed');
      this.waitingHuman?.({ kind: 'stop' });
      return true;
    }
    this.lastNotice = { kind: 'draw_declined' };
    this.onChange(this);
    return false;
  }

  // watch-mode controls
  pause(): void { this.paused = true; if (this.status !== 'over' && this.status !== 'thinking') this.set('paused'); else this.onChange(this); }
  play(): void { this.paused = false; this.stepBudget = 0; this.release(); }
  step(): void { this.stepBudget += 1; this.release(); }
  get isPaused(): boolean { return this.paused; }
  setSpeed(s: Speed): void { this.speed = s; this.onChange(this); }
  stop(): void { if (!this.over) { this.status = 'over'; this.waitingHuman?.({ kind: 'stop' }); this.release(); } }

  toRecord(): GameRecord {
    const meta = (s: Seat) => (s.kind === 'human' ? { player: 'human' } : s.player.metadata());
    const id = (s: Seat) => (s.kind === 'human' ? 'human' : s.player.id);
    return { white: id(this.seats.w), black: id(this.seats.b), startFen: this.startFen, moves: this.moves, result: this.result, termination: this.termination, metadata: { white: meta(this.seats.w), black: meta(this.seats.b), run: { app_version: __APP_VERSION__, ...this.runMeta } } };
  }

  private async gate(): Promise<void> {
    if (!this.paused) return;
    if (this.stepBudget > 0) { this.stepBudget -= 1; return; }
    this.set('paused');
    await new Promise<void>((r) => { this.resume = r; });
    this.resume = null;
    if (this.paused && this.stepBudget > 0) this.stepBudget -= 1;
  }
  private release(): void { const r = this.resume; this.resume = null; r?.(); }

  private repetitions(fen: string): number {
    const key = fen.split(' ').slice(0, 4).join(' ');
    return this.moves.filter((m) => m.fenBefore.split(' ').slice(0, 4).join(' ') === key).length;
  }

  private checkEnd(): boolean {
    if (this.over) return true;
    const out = this.board.outcome();
    if (out.over) { this.finish(out.result, out.termination); return true; }
    if (this.moves.length >= this.maxPlies) { this.finish('1/2-1/2', 'adjudication_max_plies'); return true; }
    return false;
  }
  private finish(result: GameResult, termination: Termination): void {
    this.result = result; this.termination = termination; this.status = 'over';
    this.onChange(this);
  }
  private set(s: Status): void { this.status = s; this.onChange(this); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
