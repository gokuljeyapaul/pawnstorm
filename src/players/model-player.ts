import type { IllegalPolicy, MoveMode } from '../game/types';
import type { Runtime, Sampling } from '../runtimes/types';
import { makeRng } from '../util/rng';
import { buildMessages, fitPrompt, PROMPT_PROFILE_VERSION, type ChatMessage } from './prompt';
import { runModelTurn } from './turn';
import type { Player } from './types';

export interface ModelIdentity { id: string; name: string; file: string; sha256: string; quant: string; verified: boolean; }

export interface ModelPlayerOptions {
  model: ModelIdentity;
  runtime: Runtime;
  sampling: Sampling;
  contextLength: number;
  mode: MoveMode;
  policy: IllegalPolicy;
  maxRetries: number;
  answerTimeoutMs: number;
  appVersion: string;
  device: string;
  /** seeds the casual-policy random fallback move */
  seed: number;
}

/** GBNF restricting the answer to one legal move (constrained move mode). */
export function moveGrammar(legalSan: string[]): string {
  const alts = legalSan.map((s) => JSON.stringify(s)).join(' | ');
  return `root ::= "Move: " move\nmove ::= ${alts}\n`;
}

export function makeModelPlayer(o: ModelPlayerOptions): Player {
  const rng = makeRng(o.seed);
  const info = o.runtime.info();
  if (o.mode === 'constrained' && !info.supportsGrammar) throw new Error(`move mode "constrained" is unsupported on ${info.runtime}`);
  const count = (ms: ChatMessage[]) => o.runtime.countTokens(ms);
  return {
    id: `model:${o.model.id}`,
    kind: 'model',
    metadata: () => ({
      model_id: o.model.id, model_name: o.model.name, file: o.model.file, sha256: o.model.sha256, quant: o.model.quant,
      verified: o.model.verified, runtime: info.runtime, runtime_version: info.runtimeVersion, threads: info.threads,
      multithread: info.multithread, n_ctx: info.nCtx, temperature: o.sampling.temperature, top_p: o.sampling.top_p,
      seed: o.sampling.seed, max_tokens: o.sampling.max_tokens, move_mode: o.mode, illegal_policy: o.policy,
      prompt_profile: PROMPT_PROFILE_VERSION, app_version: o.appVersion, device: o.device,
    }),
    async propose(ctx) {
      const legalSan = ctx.legal.map((m) => m.san);
      return runModelTurn({
        fen: ctx.fen, history: ctx.history, mode: o.mode, policy: o.policy, maxRetries: o.maxRetries, rng,
        ask: async (_attempt, lastError) => {
          const input = { fen: ctx.fen, history: ctx.history, mode: o.mode, legalSan, lastError };
          const fit = await fitPrompt(input, o.contextLength, o.sampling.max_tokens, count);
          const messages = fit.fits ? fit.messages : buildMessages({ ...input, historyLimit: 0 });
          return o.runtime.chat(messages, {
            sampling: o.sampling, timeoutMs: o.answerTimeoutMs,
            grammar: o.mode === 'constrained' ? moveGrammar(legalSan) : undefined,
          });
        },
      });
    },
  };
}
