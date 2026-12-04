// Chess-token protocol (prompt profile "chess-tokens-v2") for chess-native small language models
// whose vocabulary has one token per square state and per move, such as LFM2.5-230M-Chess
// (mlabonne/LFM2.5-230M-Chess, fine-tuned from LiquidAI/LFM2.5-230M-Base).
//
// The layout was reconstructed from the model card and its added-token vocabulary and confirmed by
// measurement (tools/probe_lfm.ts: with squares a8..h1 the model's *unmasked* top move was legal
// in 30/30 test positions, with a1..h8 in 0/30):
//   <|pos|> 64 x <c:piece|.> <stm:w|b> <cast:KQkq|-> <ep:file|-> <hm:0..25> <rep:0..2>
//   <|hist|> last 8 plies as <m:uci> <|eval|>  -> model emits <v:k> (win probability in [k/64,(k+1)/64))
//   ... <v:k> <|bestmove|>                     -> model emits one <m:uci>
// Moves are chosen among legal moves only: every legal move token gets the same large logit bias,
// which keeps the model's own ranking among them (D6 `constrained`). Nothing here searches: the
// move is the model's single greedy choice.
import type { Attempt, IllegalPolicy } from '../game/types';
import { makeRng } from '../util/rng';
import type { ModelIdentity } from './model-player';
import type { Player, Proposal } from './types';

export const CHESS_TOKENS_PROFILE = 'chess-tokens-v2'; // v2: the model's own value token is read each turn (v1 always passed <v:32>)
const LEGAL_BIAS = 100;

export interface TokenRuntime {
  info(): { runtime: string; runtimeVersion: string; threads: number; multithread: boolean; nCtx: number };
  tokenize(text: string): Promise<number[]>;
  complete(prompt: string, o: { max_tokens: number; temperature?: number; seed?: number; logit_bias?: Record<string, number>; logprobs?: number }): Promise<{
    logprobs: { content: { id: number; top_logprobs?: { id: number; logprob: number }[] }[] } | null; latencyMs: number; promptTokens?: number;
  }>;
}

export interface EncodeInput { fen: string; uciHistory: string[]; repetitions: number; }

export function encodePosition(p: EncodeInput): string {
  const [placement, stm, cast, ep, hm] = p.fen.split(' ');
  const out: string[] = ['<|pos|>'];
  for (const row of placement.split('/')) {
    for (const ch of row) {
      if (/\d/.test(ch)) for (let k = 0; k < Number(ch); k++) out.push('<c:.>');
      else out.push(`<c:${ch}>`);
    }
  }
  out.push(`<stm:${stm}>`, `<cast:${cast}>`, `<ep:${ep === '-' ? '-' : ep[0]}>`, `<hm:${Math.min(25, Number(hm) || 0)}>`, `<rep:${Math.min(2, p.repetitions)}>`);
  out.push('<|hist|>');
  for (const u of p.uciHistory.slice(-8)) out.push(`<m:${u}>`);
  out.push('<|eval|>');
  return out.join('');
}

export interface TokenPlayerOptions {
  model: ModelIdentity;
  runtime: TokenRuntime;
  policy: IllegalPolicy;
  appVersion: string;
  device: string;
  /** seeds the casual-policy random fallback move */
  seed: number;
}

const VALUE_TOKENS = Array.from({ length: 64 }, (_, k) => `<v:${k}>`);

export function makeTokenChessPlayer(o: TokenPlayerOptions): Player {
  const rng = makeRng(o.seed);
  const info = o.runtime.info();
  let valueIds: number[] | null = null;
  const firstId = (r: Awaited<ReturnType<TokenRuntime['complete']>>) => r.logprobs?.content?.[0]?.id;
  return {
    id: `model:${o.model.id}`,
    kind: 'model',
    metadata: () => ({
      model_id: o.model.id, model_name: o.model.name, file: o.model.file, sha256: o.model.sha256, quant: o.model.quant,
      verified: o.model.verified, runtime: info.runtime, runtime_version: info.runtimeVersion, threads: info.threads,
      multithread: info.multithread, n_ctx: info.nCtx, temperature: 0, top_p: 1, seed: o.seed, max_tokens: 1,
      move_mode: 'constrained', illegal_policy: o.policy, prompt_profile: CHESS_TOKENS_PROFILE, app_version: o.appVersion, device: o.device,
    }),
    async propose(ctx): Promise<Proposal> {
      const t0 = Date.now();
      const prompt = encodePosition({ fen: ctx.fen, uciHistory: ctx.uciHistory ?? [], repetitions: ctx.repetitions ?? 0 });
      valueIds ??= await o.runtime.tokenize(VALUE_TOKENS.join(''));
      const valueBias = valueIds.length === 64 ? Object.fromEntries(valueIds.map((id) => [String(id), LEGAL_BIAS])) : undefined;
      const ev = await o.runtime.complete(prompt, { max_tokens: 1, temperature: 0, logit_bias: valueBias, logprobs: 1 }); // the id comes back only with logprobs
      const vIdx = valueIds.indexOf(firstId(ev) ?? -1);
      const value = vIdx >= 0 ? vIdx : 32;
      const legalIds = await o.runtime.tokenize(ctx.legal.map((m) => `<m:${m.uci}>`).join(''));
      const attempts: Attempt[] = [];
      if (legalIds.length === ctx.legal.length) {
        const bias = Object.fromEntries(legalIds.map((id) => [String(id), LEGAL_BIAS]));
        const mv = await o.runtime.complete(`${prompt}<v:${value}><|bestmove|>`, { max_tokens: 1, temperature: 0, logit_bias: bias, logprobs: 1 });
        const pick = legalIds.indexOf(firstId(mv) ?? -1);
        const winPct = Math.round(((value + 0.5) / 64) * 100);
        if (pick >= 0) {
          const san = ctx.legal[pick].san;
          attempts.push({ attempt: 1, raw: `<v:${value}><m:${ctx.legal[pick].uci}>`, parse: { ok: true, san, uci: ctx.legal[pick].uci, reason: '' }, latencyMs: ev.latencyMs + mv.latencyMs, promptTokens: mv.promptTokens, temperature: 0 });
          return { san, reason: vIdx >= 0 ? `I rate my winning chances at about ${winPct}%.` : '', attempts, latencyMs: Date.now() - t0 };
        }
        attempts.push({ attempt: 1, raw: `<v:${value}> token ${firstId(mv)}`, parse: { ok: false, error: 'illegal', detail: 'the model chose a token that is not a legal move' }, latencyMs: ev.latencyMs + mv.latencyMs, temperature: 0 });
      } else {
        attempts.push({ attempt: 1, raw: '', parse: { ok: false, error: 'no_move', detail: `the model's vocabulary does not have one token per legal move (${legalIds.length} ids for ${ctx.legal.length} moves)` }, latencyMs: ev.latencyMs, temperature: 0 });
      }
      if (o.policy === 'benchmark') return { san: '', forfeit: true, attempts, latencyMs: Date.now() - t0 };
      const fallback = ctx.legal[Math.floor(rng() * ctx.legal.length)];
      return { san: fallback.san, flagged: true, attempts, latencyMs: Date.now() - t0 };
    },
  };
}

/** True when the model's vocabulary has the chess-token protocol (checked at load, fail closed). */
export async function supportsChessTokens(rt: Pick<TokenRuntime, 'tokenize'>): Promise<boolean> {
  const probe = ['<|pos|>', '<|eval|>', '<|bestmove|>', '<c:K>', '<m:e2e4>', '<v:0>'];
  const ids = await rt.tokenize(probe.join(''));
  return ids.length === probe.length;
}
