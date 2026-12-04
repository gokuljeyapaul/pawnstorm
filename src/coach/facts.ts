import type { Facts, LastMove } from './types';
export function boardFacts(fen: string, last?: LastMove | null): Facts {
  void fen; void last;
  return { turn: 'w', in_check: false, checks: [], captures: [], mates: [], material: { w: 0, b: 0 }, pieces: [], last_move: null };
}
