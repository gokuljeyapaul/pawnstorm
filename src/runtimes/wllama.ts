import { Wllama, LoggerWithoutDebug } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import pkg from '@wllama/wllama/package.json';
import type { ChatMessage } from '../players/prompt';
import type { ModelReply } from '../players/types';
import type { ChatOptions, Runtime, RuntimeInfo } from './types';

export const WLLAMA_VERSION: string = pkg.version;

export interface WllamaLoadOptions {
  nCtx: number;
  /** undefined = wllama's default (all cores when cross-origin isolated, else 1) */
  threads?: number;
  seed: number;
  chatTemplateKwargs?: Record<string, unknown>;
  /** a Jinja chat template that replaces the file's own (user override, D4) */
  chatTemplate?: string;
  onProgress?: (loaded: number, total: number) => void;
}

/** In-browser CPU inference (llama.cpp WebAssembly). GPU offload is disabled: CPU only (D4). */
export class WllamaRuntime implements Runtime {
  private w: Wllama;
  private overhead: number | null = null;
  private kwargs?: Record<string, unknown>;
  // one call at a time: a coach and a player can share one loaded model (D3), and llama.cpp runs
  // one completion per context; later calls wait their turn (their timeout starts when they run)
  private queue: Promise<unknown> = Promise.resolve();
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const run = this.queue.then(f, f);
    this.queue = run.catch(() => undefined);
    return run;
  }
  private constructor(w: Wllama, kwargs?: Record<string, unknown>) { this.w = w; this.kwargs = kwargs; }

  static async fromUrl(url: string, o: WllamaLoadOptions): Promise<WllamaRuntime> {
    const w = new Wllama({ default: wasmUrl }, { logger: LoggerWithoutDebug, suppressNativeLog: true });
    await w.loadModelFromUrl(url, {
      n_ctx: o.nCtx, n_batch: 512, n_threads: o.threads, seed: o.seed, n_gpu_layers: 0, jinja: true, warmup: false,
      useCache: false, progressCallback: o.onProgress ? ({ loaded, total }: { loaded: number; total: number }) => o.onProgress!(loaded, total) : undefined,
    });
    return new WllamaRuntime(w, o.chatTemplateKwargs);
  }

  static async fromBlob(blob: Blob, o: WllamaLoadOptions): Promise<WllamaRuntime> {
    const w = new Wllama({ default: wasmUrl }, { logger: LoggerWithoutDebug, suppressNativeLog: true });
    await w.loadModel([blob], { n_ctx: o.nCtx, n_batch: 512, n_threads: o.threads, seed: o.seed, n_gpu_layers: 0, jinja: true, warmup: false, ...(o.chatTemplate ? { chat_template: o.chatTemplate } : {}) });
    return new WllamaRuntime(w, o.chatTemplateKwargs);
  }

  info(): RuntimeInfo {
    const ctx = this.w.getLoadedContextInfo();
    return {
      runtime: 'wllama', runtimeVersion: WLLAMA_VERSION,
      threads: this.w.getNumThreads(), multithread: this.w.isMultithread(),
      nCtx: ctx.n_ctx, nCtxTrain: ctx.n_ctx_train, supportsGrammar: true, chatTemplate: this.w.getChatTemplate(),
    };
  }

  /** Raw completion over a text prompt (special tokens parsed), for chess-native token protocols. */
  complete(prompt: string, o: { max_tokens: number; temperature?: number; seed?: number; logit_bias?: Record<string, number>; logprobs?: number }) {
    return this.serial(() => this.completeNow(prompt, o));
  }
  private async completeNow(prompt: string, o: { max_tokens: number; temperature?: number; seed?: number; logit_bias?: Record<string, number>; logprobs?: number }) {
    const t0 = performance.now();
    const r = await this.w.createCompletion({ prompt, stream: false, max_tokens: o.max_tokens, temperature: o.temperature ?? 0, seed: o.seed ?? 1, logit_bias: o.logit_bias, logprobs: o.logprobs, cache_prompt: true } as never);
    const c = r.choices[0];
    // wllama's typings show the OpenAI logprobs shape; the runtime returns llama.cpp's shape with
    // token ids ({ content: [{ id, logprob, top_logprobs: [{ id, logprob }] }] }), observed in probe_lfm.
    const logprobs = c.logprobs as unknown as { content: { id: number; logprob: number; top_logprobs?: { id: number; logprob: number }[] }[] } | null;
    return { text: c.text, logprobs, promptTokens: r.usage?.prompt_tokens, latencyMs: performance.now() - t0 };
  }

  async tokenize(text: string): Promise<number[]> { return this.w.tokenize(text, { addSpecial: false, parseSpecial: true }); }

  chat(messages: ChatMessage[], o: ChatOptions): Promise<ModelReply> { return this.serial(() => this.chatNow(messages, o)); }
  private async chatNow(messages: ChatMessage[], o: ChatOptions): Promise<ModelReply> {
    const ac = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, o.timeoutMs);
    const t0 = performance.now();
    try {
      const r = await this.w.createChatCompletion({
        messages, stream: false, abortSignal: ac.signal,
        temperature: o.sampling.temperature, top_p: o.sampling.top_p, seed: o.sampling.seed, max_tokens: o.sampling.max_tokens,
        grammar: o.grammar, cache_prompt: true, chat_template_kwargs: o.chatTemplateKwargs ?? this.kwargs,
      });
      const choice = r.choices[0];
      return {
        text: choice.message.content ?? '', finish: choice.finish_reason === 'length' ? 'length' : 'stop',
        promptTokens: r.usage?.prompt_tokens, completionTokens: r.usage?.completion_tokens, latencyMs: performance.now() - t0,
      };
    } catch (e) {
      if (timedOut) return { text: '', finish: 'timeout', latencyMs: performance.now() - t0 };
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Real templated prompt size: the model's tokenizer on each message + the template's own tokens (measured once). */
  async countTokens(messages: ChatMessage[]): Promise<number> {
    const content = await this.contentTokens(messages);
    if (this.overhead === null) this.overhead = (await this.templatedTokens(messages)) - content;
    return content + this.overhead;
  }

  /** Exact templated prompt token count from the runtime itself (runs prompt processing; slow). */
  templatedTokens(messages: ChatMessage[]): Promise<number> { return this.serial(() => this.templatedNow(messages)); }
  private async templatedNow(messages: ChatMessage[]): Promise<number> {
    const r = await this.w.createChatCompletion({ messages, stream: false, max_tokens: 1, temperature: 0, cache_prompt: false, chat_template_kwargs: this.kwargs });
    return r.usage.prompt_tokens;
  }

  private async contentTokens(messages: ChatMessage[]): Promise<number> {
    let n = 0;
    for (const m of messages) n += (await this.w.tokenize(m.content, { addSpecial: false, parseSpecial: false })).length;
    return n;
  }

  async unload(): Promise<void> { await this.w.exit(); }
}
