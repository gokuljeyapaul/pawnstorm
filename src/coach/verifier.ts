import type { Color } from '../game/types';
import type { Hint, LastMove, Verdict } from './types';
export interface VerifyOptions { you: Color; last?: LastMove | null; flag?: boolean }
export function verifyHint(hint: Hint, fen: string, o: VerifyOptions): Verdict { void hint; void fen; void o; return { ok: true }; }
