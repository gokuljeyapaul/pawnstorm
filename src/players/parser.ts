import type { ParseResult } from '../game/types';

/** Parse one model reply into exactly one legal move for the side to move in `fen`. */
export function parseReply(_text: string, _fen: string): ParseResult {
  return { ok: false, error: 'no_move', detail: '' };
}

/** The short, specific error sent back to the model on a retry. */
export function retryMessage(_r: ParseResult): string { return ''; }
