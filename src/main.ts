import copy from './copy.json';
import './app/style.css';
import { ensureIsolation } from './app/isolation';
import { gameView } from './app/game-view';
import { modelsView } from './app/models-view';
import { arenaView, leaderboardView } from './app/arena-view';
import { button, h } from './app/dom';
import { clearAllData } from './app/data';
import { applyTheme, currentTheme, THEMES } from './app/theme';

applyTheme(currentTheme()); // before anything is drawn, so no screen flashes in the wrong colours
import { DEFAULT_COACH, DEFAULT_OPPONENT } from './players/preset';

const app = document.getElementById('app')!;
const VISITED = 'pawnstorm:visited';
let current: { dispose(): void } | null = null;

// Home: the three big choices (play, get coached, watch), Play first and loudest; settings behind a
// disclosure. A first visit gets one welcome line.
function homeView(): HTMLElement {
  const firstRun = !localStorage.getItem(VISITED);
  localStorage.setItem(VISITED, '1');
  const choice = (title: string, body: string, link: HTMLElement) => h('div', { class: 'card choice' }, h('h2', {}, title), h('p', {}, body), link);
  const B = copy.buttons;
  return h('section', { class: 'home', 'data-first-run': String(firstRun) },
    h('h1', {}, copy.home.headline),
    h('p', { class: 'promise' }, copy.app.promise),
    firstRun ? h('p', { class: 'welcome', 'data-testid': 'welcome' }, copy.home.first_run) : '',
    h('div', { class: 'choices' },
      choice(B.play, copy.home.play_body, h('a', { class: 'button primary big', href: `#/play?opponent=${DEFAULT_OPPONENT}` }, B.play)),
      choice(B.guided, copy.home.guided_body, h('a', { class: 'button big', href: `#/coach?opponent=${DEFAULT_OPPONENT}&coach=${DEFAULT_COACH}` }, B.guided)),
      choice(B.watch, copy.home.watch_body, h('a', { class: 'button big', href: `#/watch?white=${DEFAULT_OPPONENT}&black=${DEFAULT_OPPONENT}` }, B.watch))),
    settingsPanel());
}

// Settings (behind a disclosure on home): the colour theme, and "Clear all data", optionally keeping
// downloaded models (D8, A25)
function settingsPanel(): HTMLElement {
  const theme = h('select', { id: 'theme' }, ...THEMES.map((t) => h('option', { value: t }, copy.home[`theme_${t.replace(/-/g, '_')}` as keyof typeof copy.home]))) as HTMLSelectElement;
  theme.value = currentTheme();
  theme.addEventListener('change', () => applyTheme(theme.value));
  const keep = h('input', { type: 'checkbox', id: 'keep-models' }) as HTMLInputElement;
  keep.checked = true;
  const done = h('p', { class: 'status', 'data-testid': 'cleared', 'aria-live': 'polite', hidden: '' }, copy.home.cleared);
  const clear = button(copy.buttons.clear, async () => {
    if (!confirm(`${copy.home.clear_confirm} ${keep.checked ? copy.home.clear_confirm_keep : copy.home.clear_confirm_models}`)) return;
    clear.disabled = true;
    await clearAllData(keep.checked);
    applyTheme(currentTheme()); // the stored theme went with everything else
    theme.value = currentTheme();
    clear.disabled = false;
    done.hidden = false;
  }, { class: 'danger' });
  return h('details', { class: 'card settings' }, h('summary', {}, copy.home.settings),
    h('div', { class: 'field' }, h('label', { for: 'theme' }, copy.home.theme), theme, h('p', { class: 'muted' }, copy.home.theme_note)),
    h('label', { class: 'check', for: 'keep-models' }, keep, copy.home.keep_models), h('div', { class: 'actions' }, clear), done);
}

// "You're offline": shown on every screen while the browser has no network (A24)
function offlineBanner(): HTMLElement {
  const el = h('div', { class: 'offline', 'data-testid': 'offline', role: 'status', hidden: '' },
    h('strong', {}, copy.states.offline.title), ' ', copy.states.offline.body);
  const update = () => { el.hidden = navigator.onLine; };
  addEventListener('online', update);
  addEventListener('offline', update);
  update();
  return el;
}
app.before(offlineBanner());

/** The header on every screen: the brand (home) and the three places. */
function header(path: string): HTMLElement {
  const link = (href: string, text: string) => h('a', { href, ...(path === href.slice(1) ? { 'aria-current': 'page' } : {}) }, text);
  return h('header', { class: 'top' }, h('a', { href: '#/', class: 'brand', ...(path === '/' ? { 'aria-current': 'page' } : {}) }, copy.nav.home),
    h('nav', { 'aria-label': copy.nav.label }, link('#/arena', copy.nav.arena), link('#/leaderboard', copy.nav.leaderboard), link('#/models', copy.nav.models)));
}

function route() {
  current?.dispose();
  current = null;
  const [rawPath, query = ''] = location.hash.replace(/^#/, '').split('?');
  const path = rawPath || '/';
  const params = new URLSearchParams(query);
  app.replaceChildren();
  let view: { el: HTMLElement; dispose(): void } | null = null;
  if (path === '/play' || path === '/watch' || path === '/coach') view = gameView(path === '/play' ? 'play' : path === '/coach' ? 'guided' : 'watch', params);
  else if (path === '/arena') view = arenaView();
  else if (path === '/leaderboard') view = leaderboardView();
  else if (path === '/models') view = modelsView();
  current = view;
  app.append(header(view ? path : '/'), view ? view.el : homeView());
  window.scrollTo(0, 0);
}

async function boot() {
  // test builds only (A31): ?ui-state=<state> puts the screen in a listed state; absent from production
  if (__TEST_HOOKS__ && /[?&]ui-state=/.test(location.hash)) { const m = await import('./test-hooks/ui-states'); await m.prepare(); route(); void m.drive(); return; }
  route();
}

void ensureIsolation().then((reloading) => {
  if (reloading) return;
  window.addEventListener('hashchange', route);
  void boot();
});
