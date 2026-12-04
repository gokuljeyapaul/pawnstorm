// A01 — clean checkout: pinned manifest, the app builds, `npm run arena -- --help` works offline.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT, loadJson } from './fixtures';

interface ManifestModel { id: string; repo: string; revision: string; file: string; size: number; sha256: string; license: string; params_b: number; ci: boolean; }
const manifest = loadJson<{ models: ManifestModel[] }>('scripts/model_manifest.json').models;

describe('A01 model manifest is pinned', () => {
  it('every preset has repo, 40-hex revision, sha256, size, license; CI default fits D1', () => {
    expect(manifest.length).toBeGreaterThanOrEqual(3);
    for (const m of manifest) {
      expect(m.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(m.file).toMatch(/\.gguf$/);
      expect(m.license.length).toBeGreaterThan(3);
      expect(m.size).toBeLessThanOrEqual(1_000_000_000);
    }
    expect(manifest.filter((m) => m.ci).length).toBeGreaterThanOrEqual(1);
  });
  it('config/models.json profiles reference manifest presets', () => {
    const profiles = loadJson<{ profiles: { id: string; source: { type: string; manifestId?: string } }[] }>('config/models.json').profiles;
    const ids = new Set(manifest.map((m) => m.id));
    expect(profiles.length).toBe(manifest.length);
    for (const p of profiles) expect(p.source.type === 'preset' && ids.has(p.source.manifestId ?? '')).toBe(true);
  });
});

describe('A01 setup downloads and verifies pinned models', () => {
  it('fetch_models accepts a download whose sha256 matches and refuses (exit 1, file removed) one that does not', async () => {
    const { createServer } = await import('node:http');
    const { createHash } = await import('node:crypto');
    const { execFile } = await import('node:child_process');
    const { writeFileSync, rmSync } = await import('node:fs');
    const good = Buffer.from('GGUF pinned bytes '.repeat(64));
    const served = new Map([
      ['/org/good/resolve/' + 'a'.repeat(40) + '/good.gguf', good],
      ['/org/bad/resolve/' + 'b'.repeat(40) + '/bad.gguf', Buffer.from(good.toString().replace('pinned', 'TAMPER'))],
    ]);
    const server = createServer((req, res) => { const b = served.get(req.url ?? ''); res.statusCode = b ? 200 : 404; res.end(b ?? 'not found'); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const tmp = mkdtempSync(path.join(tmpdir(), 'pawnstorm-fetch-'));
    const sha = createHash('sha256').update(good).digest('hex');
    const entry = (id: string, rev: string) => ({ id, repo: `org/${id}`, revision: rev.repeat(40), file: `${id}.gguf`, size: good.length, sha256: sha });
    writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({ models: [entry('good', 'a'), entry('bad', 'b')] }));
    const run = (args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
      const env: NodeJS.ProcessEnv = { ...process.env, PAWNSTORM_MODEL_MANIFEST: path.join(tmp, 'manifest.json'), PAWNSTORM_MODEL_DIR: path.join(tmp, 'models'), PAWNSTORM_MODEL_BASE_URL: `http://127.0.0.1:${port}`, PAWNSTORM_FETCH_ATTEMPTS: '2', PAWNSTORM_FETCH_BACKOFF_MS: '1' };
      delete env.NODE_USE_ENV_PROXY;
      execFile('node', ['scripts/fetch_models.mjs', ...args], { cwd: ROOT, env }, (err, stdout) => resolve({ code: err ? (err.code as number) : 0, out: stdout }));
    });
    try {
      const ok = await run(['--id', 'good']);
      expect(ok.code).toBe(0);
      expect(ok.out).toMatch(/\[ok\] good .*sha256 ok/);
      expect((await run(['--id', 'good'])).out).toMatch(/\[cached\] good .*sha256 ok/);
      const bad = await run(['--id', 'bad']);
      expect(bad.code).toBe(1);
      expect(bad.out).toMatch(/verify failed: sha256/);
      expect(bad.out).toMatch(/\[FAIL\] bad/);
      expect(existsSync(path.join(tmp, 'models', 'bad.gguf'))).toBe(false);
    } finally {
      server.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('A01 arena CLI', () => {
  it('`npm run arena -- --help` prints usage offline (no proxy, no network)', () => {
    const env = { ...process.env, HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9', NO_PROXY: '' };
    const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--help'], { cwd: ROOT, env, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/--white/);
    expect(r.stdout).toMatch(/--black/);
    expect(r.stdout).toMatch(/--games/);
    expect(r.stdout).toMatch(/preset:<id>/);
    expect(r.stdout).toMatch(/ladder:L0/);
  });
  it('rejects an unknown seat with a clear message and exit code 2', () => {
    const r = spawnSync('npm', ['run', '-s', 'arena', '--', '--white', 'cloud:gpt', '--black', 'ladder:L1'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(2);
    expect(r.stderr + r.stdout).toMatch(/unknown seat/i);
  });
  it('plays ladder-only games without a browser and prints PGN, result and illegal-move count', () => {
    const out = execFileSync('npm', ['run', '-s', 'arena', '--', '--white', 'ladder:L2', '--black', 'ladder:L0', '--games', '2', '--seed', '3'], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    expect(out).toMatch(/\[White "ladder:L2"\]/);
    expect(out).toMatch(/\[Black "ladder:L0"\]/);
    expect(out).toMatch(/illegal moves: 0/i);
    expect(out.match(/^Result: /gm)?.length).toBe(2);
  });
});

describe('A01 the app builds', () => {
  it('vite build produces index.html and assets', () => {
    const out = mkdtempSync(path.join(tmpdir(), 'pawnstorm-dist-'));
    execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    expect(existsSync(path.join(out, 'index.html'))).toBe(true);
    expect(readFileSync(path.join(out, 'index.html'), 'utf8')).toMatch(/<script type="module"/);
  }, 300_000);

  it('Pages build (base /pawnstorm/) serves under the subpath with no test hooks and passes the live smoke checks', async () => {
    const out = mkdtempSync(path.join(tmpdir(), 'pawnstorm-pages-'));
    execFileSync('npx', ['vite', 'build', '--mode', 'pages', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8', timeout: 300_000 });
    const html = readFileSync(path.join(out, 'index.html'), 'utf8');
    expect(html).toMatch(/src="\/pawnstorm\/assets\//);
    expect(existsSync(path.join(out, 'arena.html'))).toBe(false);
    const { serve } = await import('../../tools/harness');
    const { smoke } = await import('../../tools/smoke_pages');
    const served = await serve({ root: out, headers: 'none', base: '/pawnstorm/' });
    try {
      expect(await smoke(served.url, { game: false })).toEqual([]);
    } finally {
      await served.close();
    }
  }, 300_000);
});
