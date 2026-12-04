// Local model servers (D4 d): an OpenAI-compatible endpoint (Ollama, llama.cpp server, LM Studio…)
// used only on loopback or a private LAN address. The address is checked before every request;
// a public host or IP, a name the browser cannot prove is local, or a redirect is refused (A13).
import copy from '../copy.json';
import type { ChatMessage } from '../players/prompt';
import type { ModelReply } from '../players/types';
import type { ChatOptions, Runtime, RuntimeInfo } from '../runtimes/types';

const M = copy.models;
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

export type EndpointCheck = { ok: true; base: string } | { ok: false; code: 'invalid' | 'scheme' | 'public' | 'name'; message: string };

function ipv4Local(a: number[]): boolean {
  const [x, y] = a;
  return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168);
}
function parseV4(h: string): number[] | null {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const a = m.slice(1).map(Number);
  return a.every((n) => n <= 255) ? a : null;
}
/** Eight 16-bit groups of an IPv6 address as the URL parser serialises it (hex only, "::" allowed). */
function parseV6(h: string): number[] | null {
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const part = (x: string) => (x ? x.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : []);
  const head = part(halves[0]);
  const rest = halves.length === 2 ? part(halves[1]) : [];
  const groups = halves.length === 2 ? [...head, ...new Array(Math.max(0, 8 - head.length - rest.length)).fill(0), ...rest] : head;
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}
function ipv6Local(g: number[]): boolean {
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return ipv4Local([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]); // ::ffff:a.b.c.d
  return false;
}

/** Is this a local model server address? Only loopback and private-LAN addresses pass (D4). */
export function checkEndpoint(raw: string): EndpointCheck {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, code: 'invalid', message: `${M.local_only} ${M.name_hint}` }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, code: 'scheme', message: `${M.local_only} ${M.name_hint}` };
  if (u.username || u.password) return { ok: false, code: 'invalid', message: `${M.local_only} ${M.name_hint}` };
  const host = u.hostname.toLowerCase();
  let local: boolean | null = null;
  if (host === 'localhost') local = true;
  else if (host.startsWith('[') && host.endsWith(']')) { const g = parseV6(host.slice(1, -1)); local = g ? ipv6Local(g) : false; }
  else { const a = parseV4(host); if (a) local = ipv4Local(a); }
  if (local === null) return { ok: false, code: 'name', message: `${M.local_only} ${M.name_hint}` };
  if (!local) return { ok: false, code: 'public', message: M.local_only };
  let path = u.pathname.replace(/\/+$/, '');
  if (path === '') path = '/v1';
  return { ok: true, base: `${u.protocol}//${u.host}${path}` };
}

export class EndpointError extends Error {
  constructor(readonly code: 'local_only' | 'redirect' | 'unreachable' | 'http' | 'model' | 'reply', message: string) { super(message); }
}

interface Opts { fetch?: typeof fetch }

async function request(f: typeof fetch, base: string, path: string, init: RequestInit): Promise<Response> {
  const c = checkEndpoint(base); // checked before every request, not only when added
  if (!c.ok) throw new EndpointError('local_only', c.message);
  let res: Response;
  try {
    res = await f(`${c.base}${path}`, { ...init, mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'manual' });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new EndpointError('unreachable', fill(M.unreachable, { url: c.base, why: String((e as Error)?.message ?? e) }));
  }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) throw new EndpointError('redirect', `${M.local_only} ${M.redirect}`);
  if (!res.ok) throw new EndpointError('http', fill(M.http, { status: res.status }));
  return res;
}

/** An OpenAI-compatible chat endpoint on the user's own machine or network. */
export class EndpointRuntime implements Runtime {
  private constructor(private f: typeof fetch, readonly base: string, readonly model: string, private nCtx: number) {}

  static async listModels(url: string, o: Opts = {}): Promise<string[]> {
    const c = checkEndpoint(url);
    if (!c.ok) throw new EndpointError('local_only', c.message);
    const f = o.fetch ?? globalThis.fetch.bind(globalThis);
    const res = await request(f, c.base, '/models', { method: 'GET' });
    let body: { data?: { id?: unknown }[] };
    try { body = await res.json(); } catch { throw new EndpointError('reply', fill(M.http, { status: 'not JSON' })); }
    return (body.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string');
  }

  /** Checks the address, then that the server answers and has the model (the first one if none named). */
  static async connect(url: string, o: Opts & { model?: string; contextLength?: number } = {}): Promise<EndpointRuntime> {
    const c = checkEndpoint(url);
    if (!c.ok) throw new EndpointError('local_only', c.message);
    const f = o.fetch ?? globalThis.fetch.bind(globalThis);
    const models = await EndpointRuntime.listModels(c.base, { fetch: f });
    const model = o.model ?? models[0];
    if (!model) throw new EndpointError('model', M.no_models);
    if (models.length && !models.includes(model)) throw new EndpointError('model', fill(M.model_missing, { model }));
    return new EndpointRuntime(f, c.base, model, o.contextLength ?? 4096);
  }

  info(): RuntimeInfo {
    return { runtime: 'endpoint', runtimeVersion: `${this.base}#${this.model}`, threads: 0, multithread: false, nCtx: this.nCtx, nCtxTrain: this.nCtx, supportsGrammar: false, chatTemplate: null };
  }

  async chat(messages: ChatMessage[], o: ChatOptions): Promise<ModelReply> {
    const ac = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, o.timeoutMs);
    const t0 = performance.now();
    try {
      const res = await request(this.f, this.base, '/chat/completions', {
        method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, messages, temperature: o.sampling.temperature, top_p: o.sampling.top_p, seed: o.sampling.seed, max_tokens: o.sampling.max_tokens, stream: false }),
      });
      const body = await res.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const choice = body.choices?.[0];
      if (!choice) throw new EndpointError('reply', fill(M.http, { status: 'no answer' }));
      return { text: choice.message?.content ?? '', finish: choice.finish_reason === 'length' ? 'length' : 'stop', promptTokens: body.usage?.prompt_tokens, completionTokens: body.usage?.completion_tokens, latencyMs: performance.now() - t0 };
    } catch (e) {
      if (timedOut) return { text: '', finish: 'timeout', latencyMs: performance.now() - t0 };
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The server's tokenizer is not reachable through this API: a deliberate over-estimate (≈3 characters per token). */
  async countTokens(messages: ChatMessage[]): Promise<number> {
    return messages.reduce((n, m) => n + Math.ceil(m.content.length / 3) + 8, 16);
  }

  async unload(): Promise<void> { /* the server owns the model */ }
}
