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
});
