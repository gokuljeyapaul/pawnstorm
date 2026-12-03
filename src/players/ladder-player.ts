import type { Player } from './types';
import type { LadderLevel } from './ladder';

export function makeLadderPlayer(level: LadderLevel, _seed: number): Player {
  return { id: `ladder:${level}`, kind: 'ladder', metadata: () => ({ bot: level }), propose: async () => ({ san: '' }) };
}
