import copy from './copy.json';
import './app/style.css';
import { ensureIsolation } from './app/isolation';
import { gameView } from './app/game-view';
import { modelsView } from './app/models-view';
import { arenaView, leaderboardView } from './app/arena-view';
import { h } from './app/dom';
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
      h('div', { class: 'card' }, h('p', {}, copy.home.models_body), h('a', { class: 'button', href: '#/models' }, copy.home.models))));
}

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
