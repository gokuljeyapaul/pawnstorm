// Settings (A38): a gear button at the top right of the header on every screen opens a dialog with
// the colour theme (A37) and "Clear all data", optionally keeping downloaded models (D8, A25).
import copy from '../copy.json';
import { button, h } from './dom';
import { clearAllData } from './data';
import { applyTheme, currentTheme, THEMES } from './theme';
import { evalEnabled, setEvalEnabled } from './eval-bar';

/** a stroked line icon; the HTML parser puts the svg in its own namespace */
function icon(paths: string[]): SVGSVGElement {
  const box = document.createElement('div');
  box.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"></svg>';
  const svg = box.firstElementChild as SVGSVGElement;
  for (const d of paths) { const p = svg.ownerDocument.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
const GEAR = [
  'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
];
const CROSS = ['M6 6l12 12', 'M18 6 6 18'];

const themeName = (t: string) => copy.home[`theme_${t.replace(/-/g, '_')}` as keyof typeof copy.home] as string;

function settingsDialog(): HTMLDialogElement {
  const theme = h('select', { id: 'theme' }, ...THEMES.map((t) => h('option', { value: t }, themeName(t)))) as HTMLSelectElement;
  const note = h('p', { class: 'muted', 'data-testid': 'theme-note' }, copy.home.theme_note);
  const sync = () => { theme.value = currentTheme(); note.hidden = theme.value !== 'colour-safe'; showEval.checked = evalEnabled(); };
  theme.addEventListener('change', () => { applyTheme(theme.value); sync(); });
  const showEval = h('input', { type: 'checkbox', id: 'show-eval' }) as HTMLInputElement;
  showEval.addEventListener('change', () => setEvalEnabled(showEval.checked));
  const keep = h('input', { type: 'checkbox', id: 'keep-models' }) as HTMLInputElement;
  keep.checked = true;
  const done = h('p', { class: 'status', 'data-testid': 'cleared', 'aria-live': 'polite', hidden: '' }, copy.home.cleared);
  const clear = button(copy.buttons.clear, async () => {
    if (!confirm(`${copy.home.clear_confirm} ${keep.checked ? copy.home.clear_confirm_keep : copy.home.clear_confirm_models}`)) return;
    clear.disabled = true;
    await clearAllData(keep.checked);
    applyTheme(currentTheme()); // the stored theme went with everything else
    sync();
    clear.disabled = false;
    done.hidden = false;
  }, { class: 'danger' });
  const close = button('', () => dialog.close(), { class: 'icon-button', 'aria-label': copy.buttons.close });
  close.append(icon(CROSS));
  const dialog = h('dialog', { class: 'settings', 'aria-labelledby': 'settings-title', 'data-testid': 'settings' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'settings-title' }, copy.home.settings), close),
    h('div', { class: 'field' }, h('label', { for: 'theme' }, copy.home.theme), theme, note),
    h('label', { class: 'check', for: 'show-eval' }, showEval, copy.home.show_eval),
    h('div', { class: 'danger-zone' },
      h('label', { class: 'check', for: 'keep-models' }, keep, copy.home.keep_models),
      h('div', { class: 'actions' }, clear), done)) as HTMLDialogElement;
  // a click on the backdrop (outside the panel) closes it too
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { done.hidden = true; });
  sync();
  (dialog as HTMLDialogElement & { sync: () => void }).sync = sync;
  return dialog;
}

let dialog: HTMLDialogElement | null = null;

/** the gear button for the header; one dialog serves every screen */
export function settingsButton(): HTMLElement {
  if (!dialog) { dialog = settingsDialog(); document.body.append(dialog); }
  const d = dialog as HTMLDialogElement & { sync: () => void };
  const b = button('', () => { d.sync(); d.showModal(); }, { class: 'icon-button gear', 'aria-label': copy.nav.settings, 'aria-haspopup': 'dialog' });
  b.append(icon(GEAR));
  return b;
}
