import copy from './copy.json';
import './app/style.css';
import { ensureIsolation } from './app/isolation';
import { gameView } from './app/game-view';
import { modelsView } from './app/models-view';
import { arenaView, leaderboardView } from './app/arena-view';
import { button, h } from './app/dom';
import { clearAllData } from './app/data';
import { DEFAULT_COACH, DEFAULT_OPPONENT } from './players/preset';

const app = document.getElementById('app')!;
let current: { dispose(): void } | null = null;

function homeView(): HTMLElement {
  const play = h('a', { class: 'button primary', href: `#/play?opponent=${DEFAULT_OPPONENT}` }, copy.home.play);
  const watch = h('a', { class: 'button', href: `#/watch?white=${DEFAULT_OPPONENT}&black=${DEFAULT_OPPONENT}` }, copy.home.watch);
  return h('section', { class: 'home' },
    h('h1', {}, copy.app.name),
    h('p', { class: 'promise' }, copy.app.promise),
    h('div', { class: 'cards' },
      h('div', { class: 'card' }, h('p', {}, copy.home.play_body), play),
      h('div', { class: 'card' }, h('p', {}, copy.home.guided_body), h('a', { class: 'button', href: `#/coach?opponent=${DEFAULT_OPPONENT}&coach=${DEFAULT_COACH}` }, copy.home.guided)),
      h('div', { class: 'card' }, h('p', {}, copy.home.watch_body), watch),
      h('div', { class: 'card' }, h('p', {}, copy.home.arena_body), h('a', { class: 'button', href: '#/arena' }, copy.home.arena)),
      h('div', { class: 'card' }, h('p', {}, copy.home.models_body), h('a', { class: 'button', href: '#/models' }, copy.home.models))),
    settingsPanel());
}

// Settings (behind a disclosure on home): "Clear all data", optionally keeping downloaded models (D8, A25)
function settingsPanel(): HTMLElement {
  const keep = h('input', { type: 'checkbox', id: 'keep-models' }) as HTMLInputElement;
  keep.checked = true;
  const done = h('p', { class: 'status', 'data-testid': 'cleared', 'aria-live': 'polite', hidden: '' }, copy.home.cleared);
  const clear = button(copy.home.clear, async () => {
    if (!confirm(`${copy.home.clear_confirm} ${keep.checked ? copy.home.clear_confirm_keep : copy.home.clear_confirm_models}`)) return;
    clear.disabled = true;
    await clearAllData(keep.checked);
    clear.disabled = false;
    done.hidden = false;
  }, { class: 'danger' });
  return h('details', { class: 'card settings' }, h('summary', {}, copy.home.settings),
    h('label', { class: 'check', for: 'keep-models' }, keep, ` ${copy.home.keep_models}`), clear, done);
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

function route() {
  current?.dispose();
  current = null;
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  app.replaceChildren();
  const header = h('header', { class: 'top' }, h('a', { href: '#/', class: 'brand' }, copy.nav.home));
  if (path === '/play' || path === '/watch' || path === '/coach') {
    const v = gameView(path === '/play' ? 'play' : path === '/coach' ? 'guided' : 'watch', params);
    current = v;
    app.append(header, v.el);
  } else if (path === '/arena' || path === '/leaderboard') {
    const v = path === '/arena' ? arenaView() : leaderboardView();
    current = v;
    header.append(h('a', { href: path === '/arena' ? '#/leaderboard' : '#/arena' }, path === '/arena' ? copy.nav.leaderboard : copy.nav.arena));
    app.append(header, v.el);
  } else if (path === '/models') {
    const v = modelsView();
    current = v;
    app.append(header, v.el);
  } else {
    app.append(homeView());
  }
  window.scrollTo(0, 0);
}

void ensureIsolation().then((reloading) => {
  if (reloading) return;
  window.addEventListener('hashchange', route);
  route();
});
