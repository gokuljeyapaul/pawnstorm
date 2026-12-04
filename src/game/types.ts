export type Color = 'w' | 'b';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type Termination =
  | 'checkmate'
  | 'stalemate'
  | 'threefold_repetition'
  | 'fifty_move_rule'
  | 'insufficient_material'
  | 'adjudication_max_plies'
  | 'forfeit_illegal'
  | 'resignation'
  | 'draw_agreed'
  | 'none';

export interface Outcome {
  over: boolean;
  result: GameResult;
  termination: Termination;
}

export type MoveMode = 'free' | 'listed' | 'constrained';
export type IllegalPolicy = 'casual' | 'benchmark';

export type ParseErrorCode =
  | 'empty'
  | 'no_move'
  | 'multiple_moves'
  | 'illegal'
  | 'ambiguous'
  | 'wrong_side'
  | 'cap_tokens'
  | 'cap_time';

export type ParseResult =
  | { ok: true; san: string; uci: string; reason: string }
  | { ok: false; error: ParseErrorCode; detail: string; candidate?: string };

export interface Attempt {
  attempt: number;
  raw: string;
  parse: ParseResult;
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  /** sampling used for this attempt (retries resample, D6) */
  temperature?: number;
  seed?: number;
}

export interface PlayedMove {
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  by: string;
  reason?: string;
  /** true when pawnstorm moved for the model (casual illegal-move policy) */
  flagged?: boolean;
  attempts?: Attempt[];
  latencyMs?: number;
}

export interface GameMetadata {
  [key: string]: string | number | boolean | undefined;
}

export interface GameRecord {
  white: string;
  black: string;
  startFen: string;
  opening?: string;
  moves: PlayedMove[];
  result: GameResult;
  termination: Termination;
  /** set when a model forfeits under the benchmark illegal-move policy */
  forfeit?: { by: Color; attempts: Attempt[] };
  /** D10 metadata, one entry per seat that is a model, plus run-level keys */
  metadata: { white: GameMetadata; black: GameMetadata; run: GameMetadata };
}
