import type { GameRecord } from './types';
import type { Player } from '../players/types';

export interface PlayGameOptions {
  white: Player;
  black: Player;
  startFen?: string;
  opening?: { id: string; moves: string[] };
  maxPlies?: number;
  run?: Record<string, string | number | boolean | undefined>;
  onMove?: (rec: GameRecord) => void;
  signal?: AbortSignal;
}

export async function playGame(_o: PlayGameOptions): Promise<GameRecord> {
  return { white: '', black: '', startFen: '', moves: [], result: '*', termination: 'none', metadata: { white: {}, black: {}, run: {} } };
}
