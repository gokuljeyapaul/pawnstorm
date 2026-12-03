import type { Proposal, ModelTurnOptions } from './types';

/** One model turn: ask, parse, retry with the specific error, then apply the illegal-move policy. */
export async function runModelTurn(_o: ModelTurnOptions): Promise<Proposal> {
  return { san: '' };
}
