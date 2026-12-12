// "Who's ahead" (A39, owner request): a bar under the board with the built-in engine's evaluation of
// the position on the board, from White's side. The engine scores each new position with a short
// search in its worker; until that score arrives the bar says it is checking, so it never shows the
// score of an earlier position. If the engine cannot start or a search fails, the bar hides and a
// note says so (fail closed). A Settings switch hides it; the choice stays in this browser.
import copy from '../copy.json';
import { fill, h } from './dom';
import type { EngineEval } from '../players/gambit/engine';

export const EVAL_KEY = 'pawnstorm:eval';
export const evalEnabled = () => localStorage.getItem(EVAL_KEY) !== 'off';
export function setEvalEnabled(on: boolean) {
  if (on) localStorage.removeItem(EVAL_KEY); else localStorage.setItem(EVAL_KEY, 'off');
  window.dispatchEvent(new Event('pawnstorm:eval'));
}

const E = copy.game;
/** White's share of the bar: a logistic curve, so a pawn moves it a little and a piece a lot; a sliver of each side always shows */
export function whiteShare(e: Pick<EngineEval, 'cp' | 'mate'>): number {
  if (e.mate !== null) return e.mate > 0 ? 1 : 0;
  return Math.min(0.97, Math.max(0.03, 1 / (1 + Math.exp(-e.cp / 250))));
}
/** the words under the bar: even within a quarter of a pawn, otherwise who is ahead and by how much */
export function evalText(e: Pick<EngineEval, 'cp' | 'mate'>): string {
  if (e.mate !== null) return fill(e.mate > 0 ? E.eval_mate_white : E.eval_mate_black, { n: Math.abs(e.mate) });
  if (Math.abs(e.cp) < 25) return E.eval_even;
  return fill(e.cp > 0 ? E.eval_white : E.eval_black, { pawns: (Math.abs(e.cp) / 100).toFixed(1) });
}

type Evaluate = (fen: string, uciHistory: string[]) => Promise<EngineEval>;

export function createEvalBar(load: () => Promise<Evaluate>) {
  const fillEl = h('div', { class: 'eval-fill' });
  // artwork, like the board: the pieces' own colours stand for White and Black
  const track = h('div', { class: 'eval-track', 'aria-hidden': 'true', 'data-art': '' }, fillEl);
  const text = h('p', { class: 'eval-text' }, '');
  const el = h('div', { class: 'eval', 'data-testid': 'eval', 'data-state': 'pending', role: 'group', 'aria-label': E.eval_title }, track, text);
  let evaluate: Promise<Evaluate> | null = null;
  let token = 0;
  let last: { fen: string; history: string[]; over: string | null } | null = null;

  const show = (state: string, fen: string, share: number | null, words: string) => {
    el.dataset.state = state;
    el.dataset.fen = fen;
    if (share !== null) { fillEl.style.width = `${(share * 100).toFixed(1)}%`; el.dataset.share = share.toFixed(3); }
    track.hidden = state === 'unavailable';
    text.textContent = words;
  };

  /** the position on the board; `over` is the result once the game has ended */
  function update(fen: string, history: string[], over: string | null = null) {
    last = { fen, history, over };
    ++token;
    el.hidden = !evalEnabled();
    if (el.hidden) return;
    if (over) {
      show('over', fen, over === '1-0' ? 1 : over === '0-1' ? 0 : 0.5, over === '1-0' ? E.eval_won_white : over === '0-1' ? E.eval_won_black : E.eval_drawn);
      return;
    }
    if (el.dataset.state === 'unavailable') return; // the engine did not start: stays hidden for this page
    el.dataset.state = 'pending';
    el.dataset.fen = fen;
    text.textContent = E.eval_checking;
    request();
  }

  // one search at a time: a position that changed while a search ran is not searched; the newest is, next
  let busy = false;
  function request() {
    if (busy || !last || last.over) return;
    const want = last, mine = token;
    busy = true;
    (evaluate ??= load()).then((ev) => ev(want.fen, want.history)).then((e) => {
      busy = false;
      if (mine === token) { el.dataset.cp = String(e.cp); el.dataset.mate = String(e.mate); el.dataset.depth = String(e.depth); show('ready', want.fen, whiteShare(e), evalText(e)); }
      else request();
    }, (err) => {
      busy = false;
      console.warn('[pawnstorm] who\'s ahead:', err);
      evaluate = null;
      if (mine === token) show('unavailable', want.fen, null, E.eval_unavailable); else request();
    });
  }
  const onToggle = () => { if (last) update(last.fen, last.history, last.over); };
  window.addEventListener('pawnstorm:eval', onToggle);
  return { el, update, dispose: () => { token++; window.removeEventListener('pawnstorm:eval', onToggle); } };
}
