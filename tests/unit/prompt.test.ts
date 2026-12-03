// A07 (fast part) — prompt assembly never cuts the FEN or the legal-move list, shortens history
// to fit context minus the answer budget; out-of-range limits.json is refused.
// The real-tokenizer half of A07 is tests/slow/tokenizer.test.ts.
import { describe, expect, it } from 'vitest';
import { asciiBoard, buildMessages, fitPrompt, type ChatMessage } from '../../src/players/prompt';
import { validateLimits } from '../../src/config/limits';
import { Board, START_FEN } from '../../src/game/rules';
import { loadJson, positions } from './fixtures';

const live = positions.filter((p) => !p.outcome.over);
const text = (ms: ChatMessage[]) => ms.map((m) => m.content).join('\n');

describe('A07 prompt content by move mode', () => {
  it.each(live.slice(0, 60).map((p) => [p.id, p] as const))('%s: listed has FEN, board and every legal move', (_id, p) => {
    const t = text(buildMessages({ fen: p.fen, history: [], mode: 'listed', legalSan: p.legal_san }));
    expect(t).toContain(p.fen);
    for (const s of p.legal_san) expect(t).toContain(s);
    expect(t).toContain(asciiBoard(p.fen).split('\n')[0]);
  });
  it('free mode does not list legal moves', () => {
    const b = new Board();
    const t = text(buildMessages({ fen: START_FEN, history: [], mode: 'free', legalSan: b.legal().map((m) => m.san) }));
    expect(t).toContain(START_FEN);
    expect(t).not.toMatch(/Nh3, |Legal moves/);
  });
  it('a retry includes the error message', () => {
    const t = text(buildMessages({ fen: START_FEN, history: [], mode: 'listed', legalSan: ['e4'], lastError: 'Ke5 is not legal here.' }));
    expect(t).toContain('Ke5 is not legal here.');
  });
  it('ascii board has 8 ranks and shows pieces', () => {
    const a = asciiBoard(START_FEN);
    expect(a.split('\n').filter((l) => /^[1-8] /.test(l))).toHaveLength(8);
    expect(a).toMatch(/r n b q k b n r/);
  });
});

describe('A07 fitting the context', () => {
  const approx = async (ms: ChatMessage[]) => Math.ceil(text(ms).length / 3);
  const longHistory = Array.from({ length: 300 }, (_, i) => (i % 2 ? 'Nf6' : 'Nf3'));
  it('shortens history to fit and never cuts FEN or the legal list', async () => {
    for (const p of live.slice(0, 40)) {
      const r = await fitPrompt({ fen: p.fen, history: longHistory, mode: 'listed', legalSan: p.legal_san }, 700, 64, approx);
      expect(r.fits).toBe(true);
      expect(r.tokens + 64).toBeLessThanOrEqual(700);
      expect(r.historyKept).toBeLessThan(300);
      const t = text(r.messages);
      expect(t).toContain(p.fen);
      for (const s of p.legal_san) expect(t).toContain(s);
    }
  });
  it('keeps the full history when it fits', async () => {
    const r = await fitPrompt({ fen: START_FEN, history: ['e4', 'e5'], mode: 'listed', legalSan: ['Nf3'] }, 4096, 64, approx);
    expect(r.historyKept).toBe(2);
    expect(r.fits).toBe(true);
  });
  it('reports fits=false (never truncates FEN/list) when even no history fits', async () => {
    const r = await fitPrompt({ fen: START_FEN, history: longHistory, mode: 'listed', legalSan: new Board().legal().map((m) => m.san) }, 200, 64, approx);
    expect(r.fits).toBe(false);
    expect(text(r.messages)).toContain(START_FEN);
  });
});

describe('A07 limits.json', () => {
  it('the committed limits.json validates', () => {
    expect(validateLimits(loadJson('config/limits.json')).ok).toBe(true);
  });
  it.each([
    ['maxModelFileBytes', 5e9], ['maxModelFileBytes', 0], ['answerTokenBudget', 0], ['answerTokenBudget', 100000],
    ['answerTimeoutMs', 10], ['maxRetries', -1], ['maxRetries', 9], ['maxPlies', 5], ['maxPlies', 'two hundred'],
  ])('refuses out-of-range %s = %s', (key, value) => {
    const bad = { ...loadJson<Record<string, unknown>>('config/limits.json'), [key]: value };
    const r = validateLimits(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toContain(key);
  });
  it('refuses missing and unknown keys', () => {
    const base = loadJson<Record<string, unknown>>('config/limits.json');
    const missing = { ...base };
    delete missing.maxPlies;
    expect(validateLimits(missing).ok).toBe(false);
    expect(validateLimits({ ...base, surprise: 1 }).ok).toBe(false);
  });
});
