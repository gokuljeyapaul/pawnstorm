import type { Hint, HintLevel, LastMove } from './types';
export function parseCoachReply(text: string, level: HintLevel): Hint | null { void text; void level; return null; }
export type HintSource = 'coach' | 'fallback' | 'rules';
export interface ShownHint extends Hint { source: HintSource; problems: string[] }
/** The hint the user sees: the coach's if it passes the verifier unchanged, else the deterministic one. */
export function settleHint(raw: Hint | null, fen: string, level: HintLevel, last?: LastMove | null): ShownHint {
  void raw; void fen; void last; return { level, text: '', source: 'coach', problems: [] };
}
