import type { Rng } from '../util/rng';

export type LadderLevel = 'L0' | 'L1' | 'L2' | 'L3';

/** Ladder bots (own code, no third-party engine): L0 random, L1 greedy, L2 minimax d2, L3 alpha-beta d3. */
export function ladderMove(_level: LadderLevel, _fen: string, _rng: Rng): string { return ''; }

/** Material for the side to move's perspective is not used; this is white minus black in pawns. */
export function material(_fen: string): number { return 0; }
