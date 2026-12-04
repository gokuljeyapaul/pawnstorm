// Shared coach types (D5): a hint has a level (1 what to look at, 2 which piece, 3 the move and
// why), an optional suggested move (level 3 only) and a short text.
import type { Color } from '../game/types';

export type HintLevel = 1 | 2 | 3;
export interface Hint { level: HintLevel; move?: string; text: string; }
export interface LastMove { uci: string; san: string; }
export interface PieceFact { square: string; piece: 'P' | 'N' | 'B' | 'R' | 'Q' | 'K'; color: Color; attackers: string[]; defenders: string[]; hanging: boolean; }
export interface Facts {
  turn: Color;
  in_check: boolean;
  checks: string[];
  captures: string[];
  mates: string[];
  material: { w: number; b: number };
  pieces: PieceFact[];
  last_move: (LastMove & { threats: string[] }) | null;
}
export type Blunder = { kind: 'hanging'; square: string; piece: PieceFact['piece'] } | { kind: 'mate'; move: string };
export type Verdict = { ok: true } | { ok: false; problems: string[] };
