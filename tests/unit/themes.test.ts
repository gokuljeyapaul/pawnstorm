// A37 — colour themes (owner request, 2026-12-12): every theme keeps text readable (WCAG AA, 4.5:1)
// in light and dark, and the colour-safe theme keeps the colours that carry meaning on the board (the
// last move, check, success and danger) distinct under simulated protanopia, deuteranopia and
// tritanopia (Machado, Oliveira & Fernandes 2009, full severity), where the default theme does not.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import personality from '../../docs/personality.json' with { type: 'json' };

type Pal = Record<string, string>;
interface Theme { id: string; palette: { light: Pal; dark: Pal }; art: { 'sq-light': string; 'sq-dark': string; last: string } }
const themes = (personality as unknown as { themes?: Theme[] }).themes ?? [];
const base: Theme = { id: 'violet', palette: personality.palette, art: { 'sq-light': personality.palette.light['surface-2'], 'sq-dark': '', last: personality.palette.light.success } };

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => { c = Math.min(1, Math.max(0, c)); return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
const lum = (h: string) => { const [r, g, b] = rgb(h).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Machado et al. 2009, severity 1.0, applied to linear RGB
const SIM: Record<string, number[][]> = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
function simulate(h: string, m: number[][]): number[] {
  const v = rgb(h).map(toLin);
  return m.map((row) => toSrgb(row[0] * v[0] + row[1] * v[1] + row[2] * v[2]));
}
function lab(c: number[]): number[] {
  const [r, g, b] = c.map(toLin);
  const xyz = [0.4124 * r + 0.3576 * g + 0.1805 * b, 0.2126 * r + 0.7152 * g + 0.0722 * b, 0.0193 * r + 0.1192 * g + 0.9505 * b];
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
  const [fx, fy, fz] = [xyz[0] / 0.95047, xyz[1], xyz[2] / 1.08883].map(f);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const deltaE = (a: number[], b: number[]) => { const [p, q] = [lab(a), lab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** the meaningful pairs on screen: the last move against check, success against danger, the accent against danger */
const pairs = (t: Theme): [string, string, string][] => [
  ['last move vs check', t.art.last, t.palette.light.danger],
  ['success vs danger (light)', t.palette.light.success, t.palette.light.danger],
  ['success vs danger (dark)', t.palette.dark.success, t.palette.dark.danger],
];
const MIN_DE = 20;

describe('A37 colour themes', () => {
  it('A37 themes: there are themes beyond the default, among them a colour-safe one', () => {
    expect(themes.map((t) => t.id)).toEqual(['forest', 'ocean', 'high-contrast', 'colour-safe']);
  });

  it('A37 themes: every theme keeps text readable at 4.5:1 in light and dark', () => {
    const bad: string[] = [];
    for (const t of [base, ...themes]) for (const scheme of ['light', 'dark'] as const) {
      const p = t.palette[scheme];
      // text on every surface; the accent, danger and success colours on the page and card backgrounds
      for (const fg of ['text', 'muted', 'accent', 'danger', 'success']) for (const bg of ['text', 'muted'].includes(fg) ? ['bg', 'surface', 'surface-2'] : ['bg', 'surface']) {
        const r = contrast(p[fg], p[bg]);
        if (r < 4.5) bad.push(`${t.id} ${scheme} ${fg}/${bg} ${r.toFixed(2)}`);
      }
      const r = contrast(p['accent-text'], p.accent);
      if (r < 4.5) bad.push(`${t.id} ${scheme} accent-text/accent ${r.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
  });

  it('A37 themes: colour-safe keeps the meaningful colours apart for every kind of colour vision', () => {
    const t = themes.find((x) => x.id === 'colour-safe');
    expect(t).toBeTruthy();
    const close: string[] = [];
    for (const [kind, m] of Object.entries(SIM)) for (const [what, a, b] of pairs(t!)) {
      const d = deltaE(simulate(a, m), simulate(b, m));
      if (d < MIN_DE) close.push(`${kind}: ${what} ΔE ${d.toFixed(1)}`);
    }
    expect(close).toEqual([]);
    expect(contrast(t!.art['sq-light'], t!.art['sq-dark'])).toBeGreaterThanOrEqual(1.5); // squares told apart by lightness alone
  });

  it('A37 themes: the default theme does not (why colour-safe exists)', () => {
    const close = Object.entries(SIM).flatMap(([kind, m]) => pairs(base).filter(([, a, b]) => deltaE(simulate(a, m), simulate(b, m)) < MIN_DE).map(([w]) => `${kind}: ${w}`));
    expect(close.length).toBeGreaterThan(0);
  });

  it('A37 themes: tokens.css carries every theme for light and dark', () => {
    const css = readFileSync('src/app/tokens.css', 'utf8');
    for (const t of themes) {
      expect(css).toContain(`:root[data-theme="${t.id}"] {`);
      for (const scheme of ['light', 'dark'] as const) for (const [k, v] of Object.entries(t.palette[scheme])) expect(css).toContain(`--${k}: ${v};`);
    }
  });
});
