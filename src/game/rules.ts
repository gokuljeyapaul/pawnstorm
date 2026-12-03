import type { Color, Outcome } from './types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface LegalMove { san: string; uci: string; }

/** Rules wrapper (chess.js underneath). */
export class Board {
  constructor(_fen: string = START_FEN) {}
  fen(): string { return ''; }
  turn(): Color { return 'w'; }
  legal(): LegalMove[] { return []; }
  play(_move: string): LegalMove | null { return null; }
  undo(): void {}
  history(): string[] { return []; }
  outcome(): Outcome { return { over: false, result: '*', termination: 'none' }; }
  perft(_depth: number): number { return 0; }
}
