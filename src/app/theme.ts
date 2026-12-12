// Colour themes (owner request, 2026-12-12): the default violet and the themes in docs/personality.json.
// The choice is kept in this browser and set on <html data-theme> before the first screen is drawn;
// tokens.css carries each theme's palette and board colours for light and dark.
import personality from '../../docs/personality.json';

export const THEME_KEY = 'pawnstorm:theme';
export const DEFAULT_THEME = 'violet';
export const THEMES = [DEFAULT_THEME, ...personality.themes.map((t) => t.id)];

export function currentTheme(): string {
  const t = localStorage.getItem(THEME_KEY);
  return t && THEMES.includes(t) ? t : DEFAULT_THEME;
}

export function applyTheme(id: string): void {
  const t = THEMES.includes(id) ? id : DEFAULT_THEME;
  if (t === DEFAULT_THEME) { delete document.documentElement.dataset.theme; localStorage.removeItem(THEME_KEY); }
  else { document.documentElement.dataset.theme = t; localStorage.setItem(THEME_KEY, t); }
}
