// The board: 64 square buttons (tap one piece, then a square; or drag), with the position exposed
// as data-fen / data-plies for screen readers and tests. Pieces are Unicode glyphs drawn as artwork
// (data-art: outside the palette check). One square is a tab stop; the arrow keys move between squares.
// Move cues, the same for every player: tapping (or starting to drag) one of your pieces marks the
// squares it can go to (data-target = move | capture); the last move is shaded on both squares
// (data-last = from | to) and the piece slides there, unless the device asks for reduced motion.
import type { Color } from '../game/types';
import copy from '../copy.json';

// the solid glyphs for both sides (white ones are filled white and outlined), so pieces read clearly
// on either square; U+FE0E keeps the pawn a text glyph, not an emoji
const SOLID: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟\uFE0E' };
const GLYPH: Record<string, string> = Object.fromEntries(Object.entries(SOLID).flatMap(([k, g]) => [[k, g], [k.toUpperCase(), g]]));
const NAME: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const FILES = 'abcdefgh';

export interface BoardView {
  el: HTMLElement;
  render(o: { grid: string[][]; fen: string; plies: number; turn: Color; interactive: boolean; lastMove?: string; check?: string | null; legal?: string[] }): void;
}

/** onMove gets "e2e4" (plus "q" for a pawn reaching the last rank). */
export function createBoard(orientation: Color, onMove: (uci: string) => void): BoardView {
  const el = document.createElement('div');
  el.className = 'board';
  el.dataset.testid = 'board';
  el.setAttribute('role', 'grid');
  el.setAttribute('aria-label', copy.game.board_label);
  el.dataset.art = '';
  const squares = new Map<string, HTMLButtonElement>();
  let grid: string[][] = [];
  let turn: Color = 'w';
  let interactive = false;
  let selected: string | null = null;
  let dragFrom: string | null = null;
  let suppressClick = false;
  let legal: string[] = [];
  let shownLast: string | undefined;
  let shownPlies = -1;
  const targeted = new Set<string>();

  const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const files = orientation === 'w' ? [...FILES] : [...FILES].reverse();
  for (const r of ranks) for (const f of files) {
    const sq = `${f}${r}`;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `sq ${(FILES.indexOf(f) + r) % 2 === 0 ? 'light' : 'dark'}`;
    b.dataset.square = sq;
    b.tabIndex = -1;
    b.addEventListener('focus', () => setTabStop(sq));
    b.addEventListener('click', () => onClick(sq));
    b.addEventListener('pointerdown', (e) => { if (interactive && own(sq)) { dragFrom = sq; showTargets(sq); b.releasePointerCapture?.(e.pointerId); } });
    // coordinates, as on a printed board: files along the bottom edge, ranks up the left edge
    if (r === ranks[7]) b.append(Object.assign(document.createElement('span'), { className: 'coord file', textContent: f }));
    if (f === files[0]) b.append(Object.assign(document.createElement('span'), { className: 'coord rank', textContent: String(r) }));
    for (const c of b.querySelectorAll('.coord')) c.setAttribute('aria-hidden', 'true');
    squares.set(sq, b);
    el.append(b);
  }
  el.addEventListener('pointerup', (e) => {
    const from = dragFrom;
    dragFrom = null;
    if (!from || !interactive) return;
    const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-square]');
    const to = target?.dataset.square;
    if (to && to !== from) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); select(null); move(from, to); }
  });
  el.addEventListener('pointercancel', () => { dragFrom = null; });
  // keyboard: one tab stop on the board, arrows move it (in screen direction), Enter or Space taps
  let tabStop = orientation === 'w' ? 'e2' : 'e7';
  function setTabStop(sq: string) {
    squares.get(tabStop)!.tabIndex = -1;
    tabStop = sq;
    squares.get(sq)!.tabIndex = 0;
  }
  setTabStop(tabStop);
  el.addEventListener('keydown', (e) => {
    const d = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    const s = orientation === 'w' ? 1 : -1;
    const f = FILES.indexOf(tabStop[0]) + d[0] * s, r = Number(tabStop[1]) + d[1] * s;
    if (f < 0 || f > 7 || r < 1 || r > 8) return;
    const next = `${FILES[f]}${r}`;
    setTabStop(next);
    squares.get(next)!.focus();
  });

  function piece(sq: string): string {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]);
    return grid[8 - r]?.[f] ?? '';
  }
  function own(sq: string): boolean {
    const p = piece(sq);
    return p !== '' && (p === p.toUpperCase() ? 'w' : 'b') === turn;
  }
  function move(from: string, to: string) {
    const p = piece(from);
    const promo = (p === 'P' && to[1] === '8') || (p === 'p' && to[1] === '1') ? 'q' : '';
    onMove(`${from}${to}${promo}`);
  }
  function select(sq: string | null) {
    if (selected) squares.get(selected)?.classList.remove('selected');
    selected = sq;
    if (sq) squares.get(sq)?.classList.add('selected');
    showTargets(sq);
  }
  /** marks every square the piece on `from` can legally go to (none for null) */
  function showTargets(from: string | null) {
    for (const s of targeted) delete squares.get(s)!.dataset.target;
    targeted.clear();
    if (!from) return;
    for (const m of legal) {
      if (m.slice(0, 2) !== from) continue;
      const to = m.slice(2, 4);
      const b = squares.get(to);
      if (!b) continue;
      // a pawn moving sideways onto an empty square is taking en passant
      const capture = piece(to) !== '' || (piece(from).toLowerCase() === 'p' && from[0] !== to[0]);
      b.dataset.target = capture ? 'capture' : 'move';
      targeted.add(to);
    }
  }
  /** the piece on `to` glides over from `from` (skipped when the device asks for reduced motion) */
  function slide(from: string, to: string) {
    const pc = squares.get(to)?.querySelector<HTMLElement>('.pc');
    const a = squares.get(from)?.getBoundingClientRect();
    const b = squares.get(to)?.getBoundingClientRect();
    if (!pc || !a || !b || typeof pc.animate !== 'function') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    pc.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'translate(0, 0)' }], { duration: 220, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
  function onClick(sq: string) {
    if (suppressClick || !interactive) return;
    if (selected === sq) { select(null); return; }
    if (selected && !own(sq)) { const from = selected; select(null); move(from, sq); return; }
    if (own(sq)) { select(sq); return; }
    if (selected) { const from = selected; select(null); move(from, sq); }
  }

  return {
    el,
    render(o) {
      grid = o.grid; turn = o.turn; interactive = o.interactive; legal = o.interactive ? o.legal ?? [] : [];
      el.dataset.fen = o.fen;
      el.dataset.plies = String(o.plies);
      el.classList.toggle('interactive', o.interactive);
      if (!o.interactive) select(null);
      for (const [sq, b] of squares) {
        const p = piece(sq);
        const pc = b.querySelector('.pc');
        if ((pc?.textContent ?? '') !== (p ? GLYPH[p] : '')) {
          pc?.remove();
          if (p) b.prepend(Object.assign(document.createElement('span'), { className: 'pc', textContent: GLYPH[p] }));
        }
        b.classList.toggle('white-piece', p !== '' && p === p.toUpperCase());
        b.classList.toggle('black-piece', p !== '' && p === p.toLowerCase());
        const last = !o.lastMove ? '' : o.lastMove.slice(0, 2) === sq ? 'from' : o.lastMove.slice(2, 4) === sq ? 'to' : '';
        if (last) b.dataset.last = last; else delete b.dataset.last;
        b.classList.toggle('check', o.check === sq);
        b.setAttribute('aria-label', p ? `${sq} ${p === p.toUpperCase() ? 'white' : 'black'} ${NAME[p.toLowerCase()]}` : sq);
      }
      // a new move (not an undo or a fresh page): slide the piece in
      if (o.lastMove && o.lastMove !== shownLast && o.plies === shownPlies + 1) slide(o.lastMove.slice(0, 2), o.lastMove.slice(2, 4));
      shownLast = o.lastMove; shownPlies = o.plies;
      if (selected && !own(selected)) select(null); else showTargets(selected);
    },
  };
}
