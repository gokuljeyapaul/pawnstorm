// A13 — local-only model servers (D4 d): loopback and private-LAN addresses are accepted; public
// hosts and IPs, names the browser cannot prove are local, and redirects are refused with the
// local-only message; nothing is sent before the address passes the check.
import { describe, it, expect } from 'vitest';
import copy from '../../src/copy.json';
import { checkEndpoint, EndpointRuntime, EndpointError } from '../../src/models/endpoint';

const LOCAL_ONLY = 'pawnstorm only talks to models on your own machine or network.';
const sampling = { temperature: 0, top_p: 1, seed: 1, max_tokens: 48 };
const msgs = [{ role: 'user' as const, content: 'Your move.' }];

function fakeFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => { calls.push({ url: String(input), init }); return answer(String(input), init); }) as typeof fetch;
  return { f, calls };
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const reply = (text: string) => ok({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 4 } });

describe('A13 local-only endpoint check', () => {
  it('the copy file carries the local-only message', () => {
    expect((copy as { models?: { local_only?: string } }).models?.local_only).toBe(LOCAL_ONLY);
  });

  it.each([
    'http://localhost:11434/v1', 'http://LOCALHOST:8080', 'http://127.0.0.1:8080/v1', 'http://127.8.9.10', 'http://[::1]:8080/v1',
    'http://10.0.0.5:1234/v1', 'http://172.16.0.1', 'http://172.31.255.254:8000', 'http://192.168.1.20:1234/v1',
    'http://[fd12:3456::1]:8080', 'http://[fc00::2]', 'https://192.168.0.9/v1', 'http://2130706433:8080' /* = 127.0.0.1 */,
  ])('accepts %s', (u) => {
    const r = checkEndpoint(u);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it.each([
    'https://api.openai.com/v1', 'http://8.8.8.8/v1', 'http://172.32.0.1', 'http://172.15.255.255', 'http://192.169.1.1', 'http://11.0.0.1',
    'http://[2001:4860:4860::8888]/v1', 'http://[::ffff:8.8.8.8]', 'http://100.64.0.1', 'http://169.254.169.254/latest', 'http://0.0.0.0:8080',
  ])('refuses the public or non-LAN address %s with the local-only message', (u) => {
    const r = checkEndpoint(u);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.startsWith(LOCAL_ONLY)).toBe(true);
  });

  it.each(['http://my-pc.lan:8080', 'http://localhost.evil.example', 'http://ollama.local:11434', 'http://example.com'])(
    'refuses the DNS name %s: the browser cannot prove where it resolves, so the user is asked for the address',
    (u) => {
      const r = checkEndpoint(u);
      expect(r.ok).toBe(false);
      if (!r.ok) { expect(r.message.startsWith(LOCAL_ONLY)).toBe(true); expect(r.code).toBe('name'); }
    },
  );

  it.each(['ftp://192.168.1.2', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url', 'http://user:pw@127.0.0.1:8080'])('refuses %s', (u) => {
    expect(checkEndpoint(u).ok).toBe(false);
  });

  it('normalises the address to the server\'s OpenAI-compatible base (…/v1)', () => {
    const a = checkEndpoint('http://127.0.0.1:8080');
    const b = checkEndpoint('http://127.0.0.1:8080/v1/');
    expect(a.ok && a.base).toBe('http://127.0.0.1:8080/v1');
    expect(b.ok && b.base).toBe('http://127.0.0.1:8080/v1');
  });
});

describe('A13 endpoint runtime sends nothing before the check, and refuses redirects', () => {
  it('a public address is refused before any request is made', async () => {
    const { f, calls } = fakeFetch(() => reply('Move: e4'));
    await expect(EndpointRuntime.connect('https://api.openai.com/v1', { fetch: f })).rejects.toThrow(LOCAL_ONLY);
    expect(calls).toHaveLength(0);
  });

  it('connect lists the server\'s models; chat posts to /chat/completions without following redirects or sending credentials', async () => {
    const { f, calls } = fakeFetch((url) => (url.endsWith('/models') ? ok({ data: [{ id: 'smollm2' }, { id: 'other' }] }) : reply('Move: e4\nReason: centre')));
    const models = await EndpointRuntime.listModels('http://127.0.0.1:9/v1', { fetch: f });
    expect(models).toEqual(['smollm2', 'other']);
    const rt = await EndpointRuntime.connect('http://127.0.0.1:9', { fetch: f, model: 'smollm2', contextLength: 2048 });
    const r = await rt.chat(msgs, { sampling, timeoutMs: 5000 });
    expect(r.text).toContain('Move: e4');
    const post = calls.find((c) => c.url === 'http://127.0.0.1:9/v1/chat/completions')!;
    expect(post.init.method).toBe('POST');
    expect(post.init.redirect).toBe('manual');
    expect(post.init.credentials).toBe('omit');
    const body = JSON.parse(String(post.init.body));
    expect(body).toMatchObject({ model: 'smollm2', messages: msgs, temperature: 0, top_p: 1, seed: 1, max_tokens: 48, stream: false });
    for (const c of calls) expect(c.init.redirect).toBe('manual');
  });

  it('a redirect (which could lead off the local network) is refused with the local-only message', async () => {
    const redirect = Object.assign(new Response(null, { status: 200 }), {});
    Object.defineProperty(redirect, 'type', { value: 'opaqueredirect' });
    Object.defineProperty(redirect, 'status', { value: 0 });
    const { f } = fakeFetch((url) => (url.endsWith('/models') ? ok({ data: [{ id: 'm' }] }) : redirect));
    const rt = await EndpointRuntime.connect('http://192.168.1.20:8080', { fetch: f, model: 'm', contextLength: 2048 });
    const err = await rt.chat(msgs, { sampling, timeoutMs: 5000 }).catch((e) => e);
    expect(err).toBeInstanceOf(EndpointError);
    expect((err as EndpointError).code).toBe('redirect');
    expect((err as Error).message.startsWith(LOCAL_ONLY)).toBe(true);
    const { f: f2 } = fakeFetch(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }));
    await expect(EndpointRuntime.listModels('http://127.0.0.1:9', { fetch: f2 })).rejects.toThrow(LOCAL_ONLY);
  });

  it('an unreachable server or an HTTP error fails closed with a reason (never a made-up move)', async () => {
    const { f } = fakeFetch(() => { throw new TypeError('Failed to fetch'); });
    const e1 = await EndpointRuntime.listModels('http://127.0.0.1:9', { fetch: f }).catch((e) => e);
    expect(e1).toBeInstanceOf(EndpointError);
    expect((e1 as EndpointError).code).toBe('unreachable');
    const { f: f500 } = fakeFetch((url) => (url.endsWith('/models') ? ok({ data: [{ id: 'm' }] }) : new Response('boom', { status: 500 })));
    const rt = await EndpointRuntime.connect('http://127.0.0.1:9', { fetch: f500, model: 'm', contextLength: 2048 });
    const e2 = await rt.chat(msgs, { sampling, timeoutMs: 5000 }).catch((e) => e);
    expect((e2 as EndpointError).code).toBe('http');
  });

  it('a slow server hits the answer time cap and reports a timeout (the illegal-move policy then applies)', async () => {
    const { f } = fakeFetch((url, init) => (url.endsWith('/models') ? ok({ data: [{ id: 'm' }] }) : new Promise<Response>((_, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))));
    const rt = await EndpointRuntime.connect('http://127.0.0.1:9', { fetch: f, model: 'm', contextLength: 2048 });
    const r = await rt.chat(msgs, { sampling, timeoutMs: 50 });
    expect(r.finish).toBe('timeout');
  });

  it('reports itself honestly: endpoint runtime, no grammar support, the server address and model', async () => {
    const { f } = fakeFetch(() => ok({ data: [{ id: 'm' }] }));
    const rt = await EndpointRuntime.connect('http://10.1.2.3:8080', { fetch: f, model: 'm', contextLength: 4096 });
    expect(rt.info()).toMatchObject({ runtime: 'endpoint', supportsGrammar: false, nCtx: 4096, runtimeVersion: 'http://10.1.2.3:8080/v1#m' });
  });
});
