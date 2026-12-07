// A15 — model profiles (D4): config/models.json validates; a bad profile is refused with the reason,
// and a move mode the runtime cannot do is shown as unsupported, never silently swapped for another.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateModelsFile, validateProfile } from '../../src/models/profile';

const file = JSON.parse(readFileSync('config/models.json', 'utf8'));
const good = () => structuredClone(file.profiles.find((p: { id: string }) => p.id === 'smollm2-360m'));
const endpoint = () => ({
  id: 'my-llama', name: 'My llama.cpp server', source: { type: 'endpoint', url: 'http://127.0.0.1:8080/v1', model: 'qwen' },
  runtime: 'endpoint', chatTemplate: 'server', contextLength: 4096,
  sampling: { temperature: 0, top_p: 1, seed: 1, max_tokens: 48 }, promptProfile: 'v2', moveModes: ['listed', 'constrained'], defaultMoveMode: 'listed',
});

describe('A15 model profile schema', () => {
  it('config/models.json validates, with every bundled profile accepted as is', () => {
    const r = validateModelsFile(file);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.profiles.map((p) => p.id)).toEqual(file.profiles.map((p: { id: string }) => p.id));
  });

  it.each(['id', 'name', 'source', 'runtime', 'chatTemplate', 'contextLength', 'sampling', 'promptProfile', 'moveModes', 'defaultMoveMode'])('refuses a profile missing "%s", naming the field', (k) => {
    const p = good(); delete p[k];
    const r = validateProfile(p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toContain(k);
  });

  it('promptHistory is optional and is "full" or "none"; anything else is refused with the reason', () => {
    for (const v of ['full', 'none']) expect(validateProfile({ ...good(), promptHistory: v }).ok).toBe(true);
    const r = validateProfile({ ...good(), promptHistory: 'some' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toContain('promptHistory: "full" or "none"');
  });

  it('refuses an unknown runtime', () => {
    const r = validateProfile({ ...good(), runtime: 'onnx-magic' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/runtime.*onnx-magic/);
  });

  it('refuses out-of-range numbers and unknown keys instead of clamping or ignoring them', () => {
    for (const bad of [{ contextLength: 16 }, { contextLength: 2048.5 }, { sampling: { ...good().sampling, temperature: 9 } }, { sampling: { ...good().sampling, max_tokens: 0 } }, { surprise: true }]) {
      const r = validateProfile({ ...good(), ...bad });
      expect(r.ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('refuses a source that does not match the runtime, and a malformed source', () => {
    expect(validateProfile({ ...good(), runtime: 'endpoint' }).ok).toBe(false);
    expect(validateProfile({ ...endpoint(), runtime: 'wllama' }).ok).toBe(false);
    expect(validateProfile({ ...good(), source: { type: 'hf', url: 'https://huggingface.co/a/b/resolve/main/m.gguf' } }).ok).toBe(false); // no sha256/size
    expect(validateProfile({ ...good(), source: { type: 'teleport' } }).ok).toBe(false);
  });

  it('constrained on a runtime without grammars is shown as unsupported, and the profile keeps its own modes', () => {
    const p = endpoint();
    const r = validateProfile(p);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.unsupportedModes).toEqual(['constrained']);
      expect(r.profile.moveModes).toEqual(['listed', 'constrained']); // not silently rewritten
      expect(r.profile.defaultMoveMode).toBe('listed');
    }
    expect(p.moveModes).toEqual(['listed', 'constrained']);
  });

  it('refuses a profile whose default move mode is unsupported on its runtime (it cannot be silently replaced)', () => {
    const r = validateProfile({ ...endpoint(), defaultMoveMode: 'constrained' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/constrained.*unsupported/);
  });

  it('a default move mode outside the profile\'s own modes is refused', () => {
    expect(validateProfile({ ...good(), moveModes: ['listed'], defaultMoveMode: 'free' }).ok).toBe(false);
  });

  it('accepts user sources: a Hugging Face file and a local file, each with its sha256 and size', () => {
    const base = { ...good(), id: 'user-1' };
    const sha = 'a'.repeat(64);
    expect(validateProfile({ ...base, source: { type: 'hf', url: 'https://huggingface.co/a/b/resolve/main/m.gguf', sha256: sha, size: 1000 } }).ok).toBe(true);
    expect(validateProfile({ ...base, source: { type: 'file', name: 'm.gguf', sha256: sha, size: 1000 } }).ok).toBe(true);
    expect(validateProfile({ ...base, source: { type: 'file', name: 'm.gguf', sha256: 'xyz', size: 1000 } }).ok).toBe(false);
  });

  it('a models file with a duplicate id, or a default opponent that names no profile, is refused', () => {
    const dup = structuredClone(file); dup.profiles.push(structuredClone(dup.profiles[0]));
    expect(validateModelsFile(dup).ok).toBe(false);
    const orphan = structuredClone(file); orphan.defaultOpponent = 'preset:nobody';
    expect(validateModelsFile(orphan).ok).toBe(false);
  });
});
