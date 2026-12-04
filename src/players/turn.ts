import { Board } from '../game/rules';
import type { Attempt, ParseResult } from '../game/types';
import { parseReply, retryMessage } from './parser';
import type { ModelTurnOptions, Proposal } from './types';

/**
 * One model turn (D6): ask, parse, retry with the specific error (up to maxRetries), then the
 * illegal-move policy: casual plays a random legal move and flags it; benchmark forfeits.
 * A time cap, or a token cap without a complete move, applies the policy at once (D11).
 */
export async function runModelTurn(o: ModelTurnOptions): Promise<Proposal> {
  const attempts: Attempt[] = [];
  let lastError: string | null = null;
  const t0 = Date.now();
  for (let attempt = 1; attempt <= o.maxRetries + 1; attempt++) {
    const reply = await o.ask(attempt, lastError);
    let parse: ParseResult;
    if (reply.finish === 'timeout') {
      parse = { ok: false, error: 'cap_time', detail: `no answer within the time cap (${Math.round(reply.latencyMs)} ms)` };
    } else {
      parse = parseReply(reply.text, o.fen);
      if (!parse.ok && reply.finish === 'length') parse = { ok: false, error: 'cap_tokens', detail: 'the answer hit the token cap without one clear move' };
    }
    attempts.push({ attempt, raw: reply.text, parse, latencyMs: reply.latencyMs, promptTokens: reply.promptTokens, completionTokens: reply.completionTokens, temperature: reply.temperature, seed: reply.seed });
    if (parse.ok) return { san: parse.san, reason: parse.reason || undefined, attempts, latencyMs: Date.now() - t0 };
    if (parse.error === 'cap_time' || parse.error === 'cap_tokens') break;
    lastError = retryMessage(parse);
  }
  if (o.policy === 'benchmark') return { san: '', forfeit: true, attempts, latencyMs: Date.now() - t0 };
  const legal = new Board(o.fen).legal();
  const mv = legal[Math.floor(o.rng() * legal.length)];
  return { san: mv.san, flagged: true, attempts, latencyMs: Date.now() - t0 };
}
