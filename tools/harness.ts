// Dev/bench/CI harness (not part of the product): a plain static file server for a built
// dist folder (optionally with COOP/COEP, optionally under a base path) that also serves the
// cached preset models at /models/, and helpers that drive the test-build page in Chromium.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Browser, Page } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain', '.gguf': 'application/octet-stream',
};

export interface Served { url: string; close(): Promise<void>; requests: string[]; }

export async function serve(opts: { root: string; headers?: 'coop-coep' | 'none'; base?: string; port?: number }): Promise<Served> {
  const root = path.resolve(ROOT, opts.root);
  const base = opts.base ?? '/';
  const requests: string[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    requests.push(url.pathname);
    if (opts.headers !== 'none') {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    let file: string;
    if (url.pathname.startsWith('/models/')) {
      file = path.join(ROOT, '.cache/models', path.basename(decodeURIComponent(url.pathname)));
    } else {
      if (!url.pathname.startsWith(base)) { res.statusCode = 404; res.end('not found'); return; }
      const rel = decodeURIComponent(url.pathname.slice(base.length));
      file = path.join(root, rel);
      if (!file.startsWith(root)) { res.statusCode = 403; res.end(); return; }
      if (!existsSync(file) || statSync(file).isDirectory()) file = existsSync(path.join(file, 'index.html')) ? path.join(file, 'index.html') : path.join(root, 'index.html');
    }
    if (!existsSync(file)) { res.statusCode = 404; res.end('not found'); return; }
    const size = statSync(file).size;
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = range[1] ? Number(range[1]) : size - Number(range[2]);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', end - start + 1);
      if (req.method === 'HEAD') { res.end(); return; }
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.setHeader('Content-Length', size);
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}${base}`, requests, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}

export interface LoadedInfo { presetId: string; threads: number; multithread: boolean; nCtx: number; runtime: string; runtimeVersion: string; crossOriginIsolated: boolean; }

/** Opens the test-build arena page; returns null if the hook is missing (e.g. a production build). */
export async function openArena(browser: Browser, url: string, onLog?: (line: string) => void): Promise<Page | null> {
  const page = await browser.newPage();
  page.on('console', (m) => onLog?.(m.text()));
  page.on('pageerror', (e) => onLog?.(`[pageerror] ${e.message}`));
  await page.goto(new URL('arena.html', url).toString());
  try {
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30_000 });
  } catch {
    return null;
  }
  return page;
}

type Hook = Record<string, (...a: unknown[]) => Promise<unknown>>;
const call = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => ((window as unknown as { __pawnstorm: Hook }).__pawnstorm[f as string])(...(a as unknown[])), [fn, args] as const) as Promise<T>;

export const loadPreset = (page: Page, presetId: string, opts: { threads?: number } = {}) => call<LoadedInfo>(page, 'load', presetId, opts);
export const countPromptTokens = (page: Page, presetId: string, messages: unknown[]) => call<number>(page, 'countTokens', presetId, messages);
export const templatedTokens = (page: Page, presetId: string, messages: unknown[]) => call<number>(page, 'templatedTokens', presetId, messages);
export const playGames = <T>(page: Page, cfg: unknown) => call<T>(page, 'playGames', cfg);
export const chat = <T>(page: Page, presetId: string, messages: unknown[], maxTokens?: number, sampling?: Partial<{ temperature: number; top_p: number; seed: number }>, grammar?: string, kwargs?: Record<string, unknown>) => call<T>(page, 'chat', presetId, messages, maxTokens, sampling, grammar, kwargs);
export const unloadPreset = (page: Page, presetId: string) => call<void>(page, 'unload', presetId);
