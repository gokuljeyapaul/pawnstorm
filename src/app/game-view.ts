// The game screen, in two shapes: play (you against a model) and watch (model against model).
// Routes: #/play?opponent=<seat>[&human=b][&fen=…][&moves=a,b,c]
//         #/watch?white=<seat>&black=<seat>[&speed=slow|normal|fast][&fen=…]
// A seat is preset:<id>, user:<id> (a model the user added) or ladder:L0..L3 (see seats.ts).
import copy from '../copy.json';
import { Board } from '../game/rules';
import type { Color } from '../game/types';
import { toPgn } from '../game/pgn';
import { DEFAULT_OPPONENT } from '../players/preset';
import { ModelLoadError, type LoadProgress } from './models';
import { loadSeat, seatLabel, type LoadedSeat } from './seats';
import { createBoard } from './board';
import { Session, SPEEDS, type Seat, type Speed } from './session';
import { button, fill, h } from './dom';

type Mode = 'play' | 'watch';

export function gameView(mode: Mode, params: URLSearchParams): { el: HTMLElement; dispose(): void } {
  const fen = params.get('fen') ?? undefined;
  const moves = params.get('moves')?.split(',').filter(Boolean);
  const speed = (params.get('speed') as Speed) in SPEEDS ? (params.get('speed') as Speed) : 'normal';
  const human: Color = params.get('human') === 'b' ? 'b' : 'w';
  const specs: Record<Color, string> = mode === 'play'
    ? (human === 'w' ? { w: 'human', b: params.get('opponent') ?? DEFAULT_OPPONENT } : { w: params.get('opponent') ?? DEFAULT_OPPONENT, b: 'human' })
    : { w: params.get('white') ?? DEFAULT_OPPONENT, b: params.get('black') ?? DEFAULT_OPPONENT };
  const label = (s: string) => seatLabel(s, copy.game.you);

  const root = h('section', { class: 'game' });
  const title = h('h1', {}, mode === 'play'
    ? fill(copy.game.title_play, { model: label(specs[human === 'w' ? 'b' : 'w']) })
    : fill(copy.game.title_watch, { white: label(specs.w), black: label(specs.b) }));
  const status = h('p', { class: 'status', 'data-testid': 'status', 'data-turn': 'loading', 'aria-live': 'polite' }, '');
  const notice = h('p', { class: 'notice', 'data-testid': 'notice', 'aria-live': 'assertive' }, '');
  const result = h('div', { class: 'result', 'data-testid': 'result', hidden: '' });
  const threads = h('p', { class: 'threads muted', 'data-testid': 'threads' }, '');
  const list = h('ol', { class: 'moves', 'data-testid': 'move-list', 'aria-label': copy.game.moves });
  const controls = h('div', { class: 'controls' });
  const orientation: Color = mode === 'play' ? human : 'w';
  let session: Session | null = null;
  let disposed = false;
  const board = createBoard(orientation, (uci) => { if (session && !session.submit(uci)) render(); });

  const typed = h('form', { class: 'type-move' }) as HTMLFormElement;
  const input = h('input', { id: 'type-move', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: copy.game.type_placeholder, 'aria-label': copy.game.type_label }) as HTMLInputElement;
  typed.append(h('label', { for: 'type-move', class: 'visually-hidden' }, copy.game.type_label), input, button(copy.game.type_submit, () => {}, { type: 'submit' }));
  typed.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim().replace(/[+#!?]+$/, '');
    if (!v || !session) return;
    if (session.submit(v) || session.submit(v.replace(/=/, '').toLowerCase())) input.value = '';
    else render();
  });

  const undoBtn = button(copy.game.undo, () => session?.undo());
  const drawBtn = button(copy.game.draw, () => { session?.offerDraw(); render(); });
  const resignBtn = button(copy.game.resign, () => session?.resign(), { class: 'danger' });
  const startBtn = button(copy.game.start, () => { if (session) { startBtn.hidden = true; void session.run(); render(); } }, { class: 'primary' });
  const pauseBtn = button(copy.game.pause, () => { if (!session) return; if (session.isPaused) session.play(); else session.pause(); render(); });
  const stepBtn = button(copy.game.step, () => session?.step());
  const speedSel = h('select', { id: 'speed', 'aria-label': copy.game.speed }) as HTMLSelectElement;
  for (const s of Object.keys(SPEEDS) as Speed[]) speedSel.append(h('option', { value: s }, copy.game[`speed_${s}`]));
  speedSel.value = speed;
  speedSel.addEventListener('change', () => session?.setSpeed(speedSel.value as Speed));
  const pgnBtn = button(copy.game.download_pgn, () => { if (session) download(`pawnstorm-${Date.now()}.pgn`, toPgn(session.toRecord())); });

  startBtn.disabled = true; // enabled once the models are loaded
  if (mode === 'play') {
    controls.append(undoBtn, drawBtn, resignBtn);
  } else {
    controls.append(startBtn, pauseBtn, stepBtn, h('label', { class: 'speed', for: 'speed' }, copy.game.speed, speedSel));
  }
  const side = h('div', { class: 'side' }, status, notice, result, controls, mode === 'play' ? typed : '', h('h2', {}, copy.game.moves), list, pgnBtn, threads);
  root.append(title, h('div', { class: 'game-layout' }, h('div', { class: 'board-wrap' }, board.el), side));

  function render() {
    if (disposed) return;
    const s = session;
    const b = s?.board ?? new Board(fen);
    const last = s?.moves[s.moves.length - 1];
    const plies = s ? s.moves.filter((m) => m.by !== 'opening').length : 0;
    board.render({ grid: b.grid(), fen: b.fen(), plies, turn: b.turn(), interactive: !!s && s.status === 'human', lastMove: last?.uci, check: b.inCheck() ? kingSquare(b) : null });
    if (!s) return;
    const turnAttr = s.status === 'human' ? 'human' : s.status === 'thinking' ? 'model' : s.status === 'paused' ? 'paused' : s.status === 'over' ? 'over' : s.status === 'error' ? 'error' : 'ready';
    status.dataset.turn = turnAttr;
    status.textContent = s.status === 'human' ? copy.game.your_turn : s.status === 'thinking' ? copy.game.thinking : s.status === 'paused' ? copy.game.paused : s.status === 'idle' ? copy.game.ready_watch : '';
    const n = s.lastNotice;
    notice.textContent = n?.kind === 'model_error' ? fill(copy.game.load_failed, { why: n.detail }) : n?.kind === 'illegal' ? copy.game.illegal : n?.kind === 'draw_accepted' ? copy.game.draw_accepted : n?.kind === 'draw_declined' ? copy.game.draw_declined : '';
    if (s.over && s.termination !== 'none') {
      result.hidden = false;
      result.dataset.result = s.result;
      const winner = s.result === '1-0' ? 0 : s.result === '0-1' ? 1 : -1;
      const names = [copy.game.white, copy.game.black];
      const humanWon = mode === 'play' && winner === (human === 'w' ? 0 : 1);
      result.textContent = s.termination === 'checkmate' && humanWon ? copy.states.success.title
        : fill(copy.result[s.termination as keyof typeof copy.result] ?? s.termination, { winner: winner >= 0 ? names[winner] : '', loser: winner >= 0 ? names[1 - winner] : '' });
    }
    undoBtn.disabled = !s.canUndo();
    drawBtn.disabled = resignBtn.disabled = s.over;
    for (const x of [undoBtn, drawBtn, resignBtn]) x.hidden = s.over;
    input.disabled = s.status !== 'human';
    startBtn.disabled = false;
    pauseBtn.textContent = s.isPaused ? copy.game.resume : copy.game.pause;
    pauseBtn.disabled = stepBtn.disabled = s.over || !startBtn.hidden;
    pgnBtn.hidden = s.moves.length === 0;
    renderMoves(s);
  }

  function renderMoves(s: Session) {
    const items = s.moves.filter((m) => m.by !== 'opening');
    while (list.children.length > items.length) list.lastElementChild!.remove();
    items.forEach((m, i) => {
      const li = list.children[i] as HTMLElement | undefined;
      if (li && li.dataset.uci === m.uci && li.dataset.ply === String(m.ply)) return;
      const sideColor: Color = m.by === 'white' ? 'w' : 'b';
      const no = Math.floor((m.ply + (s.startFen.split(' ')[1] === 'b' ? 1 : 0) + 1) / 2);
      const next = h('li', { 'data-uci': m.uci, 'data-ply': String(m.ply), 'data-side': sideColor },
        h('span', { class: 'mv' }, `${sideColor === 'w' ? `${no}.` : `${no}…`} ${m.san}`));
      if (s.seats[sideColor].kind === 'player') {
        if (m.flagged) {
          next.dataset.flagged = 'true';
          next.append(h('span', { class: 'flag' }, copy.game.flagged));
        } else if (m.reason) {
          next.dataset.reason = m.reason;
          next.append(h('span', { class: 'reason' }, m.reason));
        } else {
          next.dataset.reason = '';
        }
      }
      if (li) li.replaceWith(next); else list.append(next);
    });
    list.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
  }

  async function start() {
    render();
    const specsUsed = [...new Set(Object.values(specs).filter((s) => s !== 'human'))];
    const seats = new Map<string, LoadedSeat>();
    try {
      for (const spec of specsUsed) {
        const name = label(spec);
        const progress = (p: LoadProgress) => {
          if (disposed) return;
          status.textContent = p.phase === 'download' ? fill(copy.game.loading_model, { model: name, pct: Math.floor((100 * p.loaded) / Math.max(1, p.total)) }) : p.phase === 'verify' ? copy.game.verifying : fill(copy.game.starting, { model: name });
        };
        seats.set(spec, await loadSeat(spec, progress));
      }
    } catch (e) {
      if (disposed) return;
      status.dataset.turn = 'error';
      status.textContent = '';
      notice.textContent = fill(copy.game.load_failed, { why: e instanceof ModelLoadError && e.code === 'checksum' ? copy.game.checksum : String((e as Error).message) });
      return;
    }
    if (disposed) return;
    const seat = (spec: string, seed: number): Seat => (spec === 'human' ? { kind: 'human' } : { kind: 'player', player: seats.get(spec)!.make(seed) });
    const counted = [...seats.values()].map((x) => x.threads).filter((x): x is number => x !== null);
    if (counted.length) {
      const n = counted[0];
      threads.dataset.threads = String(n);
      threads.textContent = n > 1 ? fill(copy.game.threads_many, { n }) : copy.game.threads_one;
    }
    const seed = Number(params.get('seed') ?? Date.now() % 100000);
    session = new Session({ white: seat(specs.w, seed), black: seat(specs.b, seed + 500), startFen: fen, moves, speed, onChange: render });
    if (mode === 'play') void session.run();
    render();
  }
  void start();
  return { el: root, dispose() { disposed = true; session?.stop(); } };
}

function kingSquare(b: Board): string | null {
  const k = b.turn() === 'w' ? 'K' : 'k';
  const g = b.grid();
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if (g[r][f] === k) return `${'abcdefgh'[f]}${8 - r}`;
  return null;
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
