import type { Player } from './types';
import { ladderMove, LADDER_DESCRIPTION, type LadderLevel } from './ladder';
import { makeRng } from '../util/rng';

export function makeLadderPlayer(level: LadderLevel, seed: number): Player {
  const rng = makeRng(seed);
  return {
    id: `ladder:${level}`,
    kind: 'ladder',
    metadata: () => ({ bot: level, bot_description: LADDER_DESCRIPTION[level], seed }),
    async propose(ctx) {
      const t0 = Date.now();
      const san = ladderMove(level, ctx.fen, rng);
      return { san, latencyMs: Date.now() - t0 };
    },
  };
}
