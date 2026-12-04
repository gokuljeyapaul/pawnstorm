// Test and dev tool (never part of the product): a local OpenAI-compatible model server on loopback.
// It runs a real pinned GGUF through the real runtime (wllama in headless Chromium, the arena test
// page) and answers GET /v1/models and POST /v1/chat/completions, with CORS for the app's origin.
// It stands in for Ollama / llama.cpp server / LM Studio in A14.
//   npx tsx tools/oai_server.ts --preset smollm2-360m [--port 8090]
import http from 'node:http';
import { chromium, type Browser } from 'playwright';
import { serve, openArena, loadPreset, chat, type Served } from './harness';

export interface OaiServer { url: string; model: string; chatRequests: number; close(): Promise<void>; }

export async function startOaiServer(o: { preset: string; port?: number; root?: string }): Promise<OaiServer> {
  const site: Served = await serve({ root: o.root ?? 'dist-test', headers: 'coop-coep' });
  const browser: Browser = await chromium.launch();
  const page = await openArena(browser, site.url);
  if (!page) { await browser.close(); await site.close(); throw new Error('arena page did not open (build with npm run build:test)'); }
  await loadPreset(page, o.preset);
  let queue: Promise<unknown> = Promise.resolve(); // one model, one request at a time
  const state = { chatRequests: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'cross-origin-resource-policy': 'cross-origin' };
  const send = (res: http.ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'access-control-allow-private-network': 'true' }); res.end(); return; }
    if (req.method === 'GET' && url.pathname === '/v1/models') { send(res, 200, { object: 'list', data: [{ id: o.preset, object: 'model' }] }); return; }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        let body: { model?: string; messages?: unknown[]; temperature?: number; top_p?: number; seed?: number; max_tokens?: number };
        try { body = JSON.parse(raw); } catch { send(res, 400, { error: { message: 'bad json' } }); return; }
        if (!Array.isArray(body.messages)) { send(res, 400, { error: { message: 'messages required' } }); return; }
        state.chatRequests++;
        const job = queue.then(() => chat<{ text: string; finish: string; promptTokens?: number; completionTokens?: number }>(page, o.preset, body.messages!, body.max_tokens ?? 48, { temperature: body.temperature ?? 0, top_p: body.top_p ?? 1, seed: body.seed ?? 1 }));
        queue = job.catch(() => undefined);
        job.then((r) => send(res, 200, {
          id: `chatcmpl-${state.chatRequests}`, object: 'chat.completion', model: o.preset,
          choices: [{ index: 0, message: { role: 'assistant', content: r.text }, finish_reason: r.finish === 'length' ? 'length' : 'stop' }],
          usage: { prompt_tokens: r.promptTokens ?? 0, completion_tokens: r.completionTokens ?? 0 },
        }), (e) => send(res, 500, { error: { message: String(e) } }));
      });
      return;
    }
    send(res, 404, { error: { message: 'not found' } });
  });
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`, model: o.preset,
    get chatRequests() { return state.chatRequests; },
    async close() { await new Promise<void>((r) => server.close(() => r())); await browser.close(); await site.close(); },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
  const s = await startOaiServer({ preset: arg('--preset') ?? 'smollm2-360m', port: Number(arg('--port') ?? 8090) });
  console.log(`OpenAI-compatible test server: ${s.url}/v1 (model ${s.model}); Ctrl+C to stop`);
  process.on('SIGINT', () => { void s.close().then(() => process.exit(0)); });
}
