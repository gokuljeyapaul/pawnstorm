import type { Attempt, IllegalPolicy, MoveMode } from '../game/types';

export interface TurnContext {
  fen: string;
  history: string[];
  legal: { san: string; uci: string }[];
  ply: number;
  /** every move of the game so far in UCI (including opening moves) */
  uciHistory?: string[];
  /** how many times the current position occurred before (0, 1, 2+) */
  repetitions?: number;
}

export interface Proposal {
  san: string;
  reason?: string;
  attempts?: Attempt[];
  flagged?: boolean;
  /** benchmark policy: the model forfeits the game */
  forfeit?: boolean;
  latencyMs?: number;
}

export interface Player {
  id: string;
  kind: 'human' | 'ladder' | 'model';
  propose(ctx: TurnContext): Promise<Proposal>;
  metadata(): Record<string, string | number | boolean | undefined>;
}

export interface ModelReply { text: string; finish: 'stop' | 'length' | 'timeout'; promptTokens?: number; completionTokens?: number; latencyMs: number; temperature?: number; seed?: number; }

export interface ModelTurnOptions {
  fen: string;
  history: string[];
  mode: MoveMode;
  policy: IllegalPolicy;
  maxRetries: number;
  rng: () => number;
  /** asks the model; `lastError` is the retry message for attempts > 1 */
  ask: (attempt: number, lastError: string | null) => Promise<ModelReply>;
}
