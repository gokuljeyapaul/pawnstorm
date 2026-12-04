// Local model servers (D4 d): local-only address check and the OpenAI-compatible runtime. (skeleton)
export type EndpointCheck = { ok: true; base: string } | { ok: false; code: 'invalid' | 'scheme' | 'public' | 'name'; message: string };
export function checkEndpoint(_raw: string): EndpointCheck { return { ok: false, code: 'invalid', message: '' }; }
export class EndpointError extends Error { constructor(readonly code: string, message: string) { super(message); } }
export class EndpointRuntime {
  static async listModels(_url: string, _o: { fetch?: typeof fetch } = {}): Promise<string[]> { throw new EndpointError('unreachable', 'not implemented'); }
  static async connect(_url: string, _o: { fetch?: typeof fetch; model?: string; contextLength?: number } = {}): Promise<never> { throw new EndpointError('unreachable', 'not implemented'); }
}
