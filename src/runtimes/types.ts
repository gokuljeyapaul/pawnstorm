import type { ChatMessage } from '../players/prompt';
import type { ModelReply } from '../players/types';

export interface Sampling {
  temperature: number; top_p: number; seed: number; max_tokens: number;
  /** temperature for retries after a rejected reply (seeded, so still reproducible); absent = temperature */
  retry_temperature?: number;
}

export interface RuntimeInfo {
  runtime: string;
  runtimeVersion: string;
  threads: number;
  multithread: boolean;
  nCtx: number;
  nCtxTrain: number;
  supportsGrammar: boolean;
  chatTemplate: string | null;
}

export interface ChatOptions {
  sampling: Sampling;
  timeoutMs: number;
  /** GBNF grammar (constrained move mode) */
  grammar?: string;
  chatTemplateKwargs?: Record<string, unknown>;
}

export interface Runtime {
  info(): RuntimeInfo;
  chat(messages: ChatMessage[], o: ChatOptions): Promise<ModelReply>;
  countTokens(messages: ChatMessage[]): Promise<number>;
  unload(): Promise<void>;
}
