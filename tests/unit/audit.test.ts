// A26 — privacy and build audit of the production build (`dist/`, built by scripts/setup.sh with
// `vite build`): no telemetry or analytics code, a strict Content-Security-Policy, no test hooks,
// no reference engine. A29 (source half) — browser only: the product source has no server or API
// code, and the only hosts it names are Hugging Face (model downloads) and loopback/LAN (D4).
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DIST = path.join(ROOT, 'dist');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const rel = (p: string) => path.relative(ROOT, p);
const textFiles = (dir: string) => walk(dir).filter((f) => /\.(html|js|mjs|css|json|webmanifest|txt)$/.test(f));

/** Parse the CSP from the production index.html's <meta http-equiv="Content-Security-Policy">. */
function csp(): Map<string, string[]> {
  const html = readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  const out = new Map<string, string[]>();
  if (!m) return out;
  for (const part of m[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out.set(name.toLowerCase(), values);
  }
  return out;
}

describe('A26 production build audit', () => {
  it('the production build exists (scripts/setup.sh builds it)', () => {
    expect(existsSync(path.join(DIST, 'index.html'))).toBe(true);
  });

  it('has a strict Content-Security-Policy: self by default, no eval, no plugins, no framing', () => {
    const p = csp();
    expect(p.get('default-src')).toEqual(["'self'"]);
    expect(p.get('object-src')).toEqual(["'none'"]);
    expect(p.get('base-uri')).toEqual(["'self'"]);
    expect(p.get('frame-ancestors') ?? p.get('frame-src')).toBeDefined();
    const script = p.get('script-src') ?? [];
    expect(script).toContain("'self'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script.filter((s) => /^https?:/.test(s)), 'no remote scripts').toEqual([]);
  });

  it('connect-src allows only this site, the Hugging Face download hosts and local model servers (D4, D16)', () => {
    const connect = csp().get('connect-src') ?? [];
    expect(connect).toContain("'self'");
    expect(connect).toContain('https://huggingface.co');
    const remote = connect.filter((s) => /^(https|wss):/.test(s) || s === 'https:' || s === '*');
    for (const s of remote) expect(s, `connect-src ${s}`).toMatch(/^https:\/\/(huggingface\.co|\*\.hf\.co|\*\.huggingface\.co)$/);
    expect(connect).not.toContain('*');
    expect(connect).not.toContain('https:');
  });

  const files = existsSync(DIST) ? textFiles(DIST) : [];
  const all = () => files.map((f) => [rel(f), readFileSync(f, 'utf8')] as const);

  it('contains no telemetry or analytics code', () => {
    const banned = /google-analytics|googletagmanager|gtag\(|\bsentry\b|segment\.io|mixpanel|posthog|plausible\.io|amplitude|hotjar|datadog|newrelic|clarity\.ms|sendBeacon/i;
    for (const [f, s] of all()) expect(s.match(banned)?.[0], f).toBeUndefined();
  });

  it('has no test hooks: no hook global, no test entry page, no ?ui-state handler', () => {
    expect(existsSync(path.join(DIST, 'arena.html'))).toBe(false);
    for (const [f, s] of all()) {
      expect(s.includes('__pawnstorm'), `${f}: hook global`).toBe(false);
      expect(s.includes('ui-state'), `${f}: ui-state hook`).toBe(false);
      expect(s.includes('coachFixtureHints'), `${f}: bench hook`).toBe(false);
    }
  });

  it('does not contain the reference engine (Stockfish is bench-only, GPL)', () => {
    for (const f of walk(DIST)) expect(path.basename(f).toLowerCase(), rel(f)).not.toMatch(/stockfish|sf\d+.*\.wasm/);
    // the engine itself: its files, its UCI handshake, or any WASM that is not the inference runtime
    // (the word may appear in a model's license note: LFM2.5-230M-Chess was distilled from it)
    for (const [f, s] of all()) expect(s.match(/stockfish[\w.-]*\.(js|wasm)|\buciok\b|Stockfish \d/i)?.[0], f).toBeUndefined();
    for (const f of walk(DIST).filter((x) => x.endsWith('.wasm'))) expect(path.basename(f), rel(f)).toMatch(/^wllama/);
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => /stockfish/i.test(d))).toEqual([]);
  });
});

describe('A29 browser only: the product source has no server or API code', () => {
  const src = walk(path.join(ROOT, 'src')).filter((f) => /\.(ts|js|html|json)$/.test(f) && !f.includes(`${path.sep}test-hooks${path.sep}`));
  const read = () => src.map((f) => [rel(f), readFileSync(f, 'utf8')] as const);

  it('imports no server modules and starts no server', () => {
    const server = /from ['"](node:)?(http|https|net|dgram|child_process|fs|express|koa|fastify|ws)['"]|createServer\(|\.listen\(|WebSocketServer|process\.env/;
    for (const [f, s] of read()) expect(s.match(server)?.[0], f).toBeUndefined();
  });

  it('names no hosts but Hugging Face and loopback/LAN', () => {
    for (const [f, s] of read()) {
      const urls = [...s.matchAll(/https?:\/\/([a-z0-9.[\]:-]+)/gi)].map((m) => m[1].toLowerCase());
      for (const host of urls) expect(host, `${f}: ${host}`).toMatch(/^(huggingface\.co|localhost(:\d+)?|127\.0\.0\.1(:\d+)?|\[::1\](:\d+)?)$/);
    }
  });
});
