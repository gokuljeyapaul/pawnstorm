// A31 — kit-only colour: src/app/tokens.css is generated from docs/personality.json (light and dark
// palettes, type stacks, scale, radii, space unit) and is the only file under src/ that may spell a
// colour; every other stylesheet and script uses the tokens (the colour-literal scan is empty).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import personality from '../../docs/personality.json';
import { renderTokens } from '../../tools/gen_tokens';

const SRC = 'src';
const TOKENS = 'src/app/tokens.css';
const COLOUR = /#[0-9a-fA-F]{3,8}\b(?![\w/-])|\brgba?\(|\bhsla?\(/g;
/** named colours count only in stylesheets (in scripts "white" and "black" are chess sides) */
const NAMED = /:\s*[^;{}]*(?<![\w-])(?:white|black|red|blue|green|gray|grey|pink|purple|orange|yellow)(?![\w-])/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|css|html)$/.test(n) ? [p] : [];
  });
}

describe('tokens and colour literals', () => {
  it('tokens.css is generated from personality.json and up to date', () => {
    expect(existsSync(TOKENS), `${TOKENS} exists`).toBe(true);
    expect(readFileSync(TOKENS, 'utf8')).toBe(renderTokens(personality));
  });
  it('tokens.css carries every palette colour for both schemes', () => {
    const css = renderTokens(personality);
    for (const scheme of ['light', 'dark'] as const) for (const [k, v] of Object.entries(personality.palette[scheme])) expect(css).toContain(`--${k}: ${v};`);
  });
  it('no colour literal anywhere under src/ except tokens.css', () => {
    const hits: string[] = [];
    for (const f of [...files(SRC), 'index.html']) {
      if (f === TOKENS || f.endsWith('.json')) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments
        for (const m of line.matchAll(COLOUR)) hits.push(`${f}:${i + 1}: ${m[0]}`);
        if (f.endsWith('.css')) for (const m of line.matchAll(NAMED)) hits.push(`${f}:${i + 1}: ${m[0].trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
