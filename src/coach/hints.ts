import type { Blunder, Hint, HintLevel, LastMove } from './types';
export function deterministicHint(fen: string, level: HintLevel, last?: LastMove | null): Hint { void fen; void last; return { level, text: '' }; }
export function detectBlunder(fenBefore: string, uci: string): Blunder | null { void fenBefore; void uci; return null; }
export function blunderText(b: Blunder, fenAfter: string): string { void b; void fenAfter; return ''; }
