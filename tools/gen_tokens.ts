// Generates src/app/tokens.css from docs/personality.json (A31): the palette for light and dark,
// the type stacks and scale, the radii, the space unit, and the board artwork's colours. tokens.css is the only file under src/
// that spells a colour; tests/unit/tokens.test.ts checks it is up to date.
//   npx tsx tools/gen_tokens.ts          # rewrite src/app/tokens.css
import { writeFileSync } from 'node:fs';

export interface Theme { id: string; palette: Record<'light' | 'dark', Record<string, string>>; art: Record<'sq-light' | 'sq-dark' | 'last', string> }
interface Personality {
  palette: Record<'light' | 'dark', Record<string, string>>;
  themes?: Theme[];
  type: { stacks: string[]; scale: number[] };
  radius: number[];
  space_unit: number;
}

export function renderTokens(p: Personality): string {
  const vars = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `  --${k}: ${v};`).join('\n');
  const [body, display, mono] = p.type.stacks;
  const shared = [
    `  --font-body: ${body};`,
    `  --font-display: ${display};`,
    `  --font-mono: ${mono};`,
    ...p.type.scale.map((s) => `  --text-${s}: ${s}px;`),
    ...p.radius.map((r) => `  --radius-${r}: ${r}px;`),
    `  --space: ${p.space_unit}px;`,
    // board artwork (exempt from the palette check, data-art): from the light palette in both schemes,
    // so the board and pieces look the same in light and dark
    `  --art-sq-light: ${p.palette.light['surface-2']};`,
    `  --art-sq-dark: color-mix(in srgb, ${p.palette.light.accent} 42%, ${p.palette.light['surface-2']});`,
    `  --art-piece-white: ${p.palette.light.surface};`,
    `  --art-piece-black: ${p.palette.light.text};`,
    `  --art-last: ${p.palette.light.success};`,
  ].join('\n');
  // the other themes (owner request, 2026-12-12): <html data-theme="…"> swaps the palette and the board artwork
  const themes = (p.themes ?? []).map((t) => {
    const art = [`  --art-sq-light: ${t.art['sq-light']};`, `  --art-sq-dark: ${t.art['sq-dark']};`, `  --art-last: ${t.art.last};`].join('\n');
    return `:root[data-theme="${t.id}"] {
${art}
${vars(t.palette.light)}
}
@media (prefers-color-scheme: dark) {
  :root[data-theme="${t.id}"] {
${vars(t.palette.dark).replace(/^/gm, '  ')}
  }
}
`;
  }).join('');
  return `/* Generated from docs/personality.json by tools/gen_tokens.ts. Do not edit. */
:root {
  color-scheme: light dark;
${shared}
${vars(p.palette.light)}
}
@media (prefers-color-scheme: dark) {
  :root {
${vars(p.palette.dark).replace(/^/gm, '  ')}
  }
}
${themes}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { default: personality } = await import('../docs/personality.json', { with: { type: 'json' } });
  writeFileSync('src/app/tokens.css', renderTokens(personality as Personality));
  console.log('wrote src/app/tokens.css');
}
