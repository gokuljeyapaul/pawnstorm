import copy from './copy.json';
import './app/fonts.css';
import './app/style.css';
import { ensureIsolation } from './app/isolation';
import { gameView } from './app/game-view';
import { modelsView } from './app/models-view';
import { arenaView, leaderboardView } from './app/arena-view';
import { h } from './app/dom';
import { applyTheme, currentTheme } from './app/theme';
import { settingsButton } from './app/settings';

applyTheme(currentTheme()); // before anything is drawn, so no screen flashes in the wrong colours
import { DEFAULT_COACH, DEFAULT_OPPONENT } from './players/preset';

const app = document.getElementById('app')!;
const VISITED = 'pawnstorm:visited';
let current: { dispose(): void } | null = null;

// Home: the promise, the three big choices (play, get coached, watch) with Play first and loudest,
// and three plain facts. A first visit gets one welcome line. Settings live behind the header's gear.
function homeView(): HTMLElement {
  const firstRun = !localStorage.getItem(VISITED);
  localStorage.setItem(VISITED, '1');
  const H = copy.home;
  const B = copy.buttons;
  const choice = (glyph: string, title: string, body: string, link: HTMLElement) =>
    h('div', { class: 'card choice' }, h('div', { class: 'choice-head' }, h('span', { class: 'glyph', 'aria-hidden': 'true' }, glyph), h('h2', {}, title)), h('p', {}, body), link);
  return h('section', { class: 'home', 'data-first-run': String(firstRun) },
    h('div', { class: 'hero' },
      h('h1', {}, H.headline),
      h('p', { class: 'promise' }, copy.app.promise)),
    firstRun ? h('p', { class: 'welcome', 'data-testid': 'welcome' }, H.first_run) : '',
    h('div', { class: 'choices' },
      choice('\u265F\uFE0E', H.play_title, H.play_body, h('a', { class: 'button primary big', href: `#/play?opponent=${DEFAULT_OPPONENT}` }, B.play)),
      choice('\u265D\uFE0E', H.guided_title, H.guided_body, h('a', { class: 'button big', href: `#/coach?opponent=${DEFAULT_OPPONENT}&coach=${DEFAULT_COACH}` }, B.guided)),
      choice('\u265E\uFE0E', H.watch_title, H.watch_body, h('a', { class: 'button big', href: `#/watch?white=${DEFAULT_OPPONENT}&black=${DEFAULT_OPPONENT}` }, B.watch))),
    h('ul', { class: 'facts', 'aria-label': H.facts_label }, ...H.facts.map((f) => h('li', {}, f))));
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

/** The header on every screen: the brand (home), the three places, and the Settings gear at the top right. */
function header(path: string): HTMLElement {
  const link = (href: string, text: string) => h('a', { href, ...(path === href.slice(1) ? { 'aria-current': 'page' } : {}) }, text);
  return h('header', { class: 'top' }, h('div', { class: 'top-inner' },
    h('a', { href: '#/', class: 'brand', 'aria-label': copy.nav.home, ...(path === '/' ? { 'aria-current': 'page' } : {}) }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '\u265E\uFE0E'), h('span', { class: 'brand-name' }, copy.nav.home)),
    h('nav', { 'aria-label': copy.nav.label }, link('#/arena', copy.nav.arena), link('#/leaderboard', copy.nav.leaderboard), link('#/models', copy.nav.models)),
    settingsButton()));
}
let top: HTMLElement | null = null;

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
  // the header sits outside <main>, above it (a page banner); it is redrawn for the current place
  const hd = header(view ? path : '/');
  if (top) top.replaceWith(hd); else app.before(hd);
  top = hd;
  app.append(view ? view.el : homeView());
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
