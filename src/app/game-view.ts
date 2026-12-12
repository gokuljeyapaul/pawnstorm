// The game screen, in three shapes: play (you against a model), guided (play with a coach) and
// watch (model against model).
// Routes: #/play?opponent=<seat>[&human=b][&fen=…][&moves=a,b,c]
//         #/coach?opponent=<seat>&coach=rules|preset:<id>|user:<id>[&human=b][&fen=…][&moves=…]
//         #/watch?white=<seat>&black=<seat>[&speed=slow|normal|fast][&fen=…]
// A seat is preset:<id>, user:<id> (a model the user added), ladder:L0..L3 or engine:gambit (see seats.ts).
import copy from '../copy.json';
import { Board } from '../game/rules';
import type { Color } from '../game/types';
import { toPgn } from '../game/pgn';
import { DEFAULT_COACH, DEFAULT_OPPONENT } from '../players/preset';
import type { Coach, ShownHint } from '../coach/coach';
import { rulesCoach } from '../coach/coach';
import type { HintLevel } from '../coach/types';
import { ModelLoadError, type LoadProgress } from './models';
import { COACH_PROMPT_VERSION, coachLabel, loadCoach, loadSeat, seatAbout, seatLabel, type LoadedSeat } from './seats';
import { createBoard } from './board';
import { createEvalBar } from './eval-bar';
import { Session, SPEEDS, type Seat, type Speed } from './session';
import { button, fill, h } from './dom';
import { getPreset } from '../players/preset';
import { ENGINE_SEAT, GAMBIT } from '../players/gambit/pin';
import { saveResult } from '../bench/store';
import { coachGroups, pickField, playerGroups } from './pick';
import { fingerprintOf } from '../bench/fingerprint';
import type { MoveMode } from '../game/types';

type Mode = 'play' | 'guided' | 'watch';

// a computer reply in a game against you waits at least this long, so your own move is seen to land first
const REPLY_PAUSE_MS = 600;

export function gameView(mode: Mode, params: URLSearchParams): { el: HTMLElement; dispose(): void } {
  const fen = params.get('fen') ?? undefined;
  const moves = params.get('moves')?.split(',').filter(Boolean);
  const speed = (params.get('speed') as Speed) in SPEEDS ? (params.get('speed') as Speed) : 'normal';
  const human: Color = params.get('human') === 'b' ? 'b' : 'w';
  const playing = mode !== 'watch';
  const coachSpec = params.get('coach') ?? DEFAULT_COACH;
  const specs: Record<Color, string> = playing
    ? (human === 'w' ? { w: 'human', b: params.get('opponent') ?? DEFAULT_OPPONENT } : { w: params.get('opponent') ?? DEFAULT_OPPONENT, b: 'human' })
    : { w: params.get('white') ?? DEFAULT_OPPONENT, b: params.get('black') ?? DEFAULT_OPPONENT };
  const label = (s: string) => seatLabel(s, copy.game.you);

  const root = h('section', { class: 'game' });
  const title = h('h1', {}, playing
    ? fill(mode === 'guided' ? copy.coach.title : copy.game.title_play, { model: label(specs[human === 'w' ? 'b' : 'w']) })
    : fill(copy.game.title_watch, { white: label(specs.w), black: label(specs.b) }));
  const status = h('p', { class: 'status', 'data-testid': 'status', 'data-turn': 'loading', 'aria-live': 'polite' }, '');
  const notice = h('p', { class: 'notice', 'data-testid': 'notice', 'aria-live': 'assertive' }, '');
  const result = h('div', { class: 'result', 'data-testid': 'result', hidden: '' });
  const threads = h('p', { class: 'threads', 'data-testid': 'threads' }, '');
  const errorDetail = h('p', { 'data-testid': 'error-detail', hidden: '' }, '');
  const seatLines = (Object.entries(specs) as [Color, string][]).filter(([, s]) => s !== 'human').map(([c, s]) => h('p', {}, fill(copy.how.seat, { side: c === 'w' ? copy.game.white : copy.game.black, id: s }), seatFile(s)));
  const how = h('details', { class: 'how', 'data-how': '' }, h('summary', {}, copy.how.title), ...seatLines, threads, errorDetail);
  const list = h('ol', { class: 'moves', 'data-testid': 'move-list', 'aria-label': copy.game.moves });
  // the move list is an accordion, closed by default: the page does not grow as you play (owner request)
  const movesSummary = h('summary', {}, copy.game.moves);
  const movesPanel = h('details', { class: 'moves-panel', 'data-testid': 'moves' }, movesSummary, list);
  const controls = h('div', { class: 'controls' });
  const orientation: Color = playing ? human : 'w';
  let session: Session | null = null;
  let disposed = false;
  const board = createBoard(orientation, (uci) => { if (session && !session.submit(uci)) render(); });
  // who's ahead (A39): the built-in engine's evaluation of the position on the board
  const evalBar = createEvalBar(async () => (await import('../players/gambit/browser')).loadEvaluator(copy.game.engine_damaged));

  const typed = h('form', { class: 'type-move' }) as HTMLFormElement;
  const input = h('input', { id: 'type-move', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: copy.game.type_placeholder, 'aria-label': copy.game.type_label }) as HTMLInputElement;
  typed.append(input, button(copy.buttons.move, () => {}, { type: 'submit' }));
  typed.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim().replace(/[+#!?]+$/, '');
    if (!v || !session) return;
    if (session.submit(v) || session.submit(v.replace(/=/, '').toLowerCase())) input.value = '';
    else render();
  });

  const undoBtn = button(copy.buttons.undo, () => session?.undo());
  const drawBtn = button(copy.buttons.draw, () => { session?.offerDraw(); render(); });
  const resignBtn = button(copy.buttons.resign, () => session?.resign(), { class: 'danger' });
  const startBtn = button(copy.buttons.start, () => { if (session) { startBtn.hidden = true; void session.run(); render(); } }, { class: 'big' });
  const pauseBtn = button(copy.buttons.pause, () => { if (!session) return; if (session.isPaused) session.play(); else session.pause(); render(); });
  const stepBtn = button(copy.buttons.step, () => session?.step());
  const speedSel = h('select', { id: 'speed', 'aria-label': copy.game.speed }) as HTMLSelectElement;
  for (const s of Object.keys(SPEEDS) as Speed[]) speedSel.append(h('option', { value: s }, copy.game[`speed_${s}`]));
  speedSel.value = speed;
  speedSel.addEventListener('change', () => session?.setSpeed(speedSel.value as Speed));
  const pgnBtn = button(copy.buttons.save_pgn, () => { if (session) download(`pawnstorm-${Date.now()}.pgn`, toPgn(session.toRecord())); });

  startBtn.disabled = true; // enabled once the models are loaded
  if (playing) {
    controls.append(undoBtn, drawBtn, resignBtn);
  } else {
    controls.append(startBtn, pauseBtn, stepBtn, h('label', { class: 'speed', for: 'speed' }, copy.game.speed, speedSel));
  }
  // --- guided mode: the coach panel (one primary action, "Get a hint", one level deeper per press)
  let coach: Coach | null = null;
  let hintState: { fen: string; level: HintLevel; shown: ShownHint | null; busy: boolean } | null = null;
  let flagState: { ply: number; uci: string; text: string; source: string } | null = null;
  let checkedPly = 0;
  let coachNotice = ''; // stays visible: the coach model did not load, hints come from board rules
  const coachName = h('p', { class: 'muted', 'data-testid': 'coach' }, fill(copy.coach.coach_label, { coach: coachLabel(coachSpec) }));
  const hintBtn = button(copy.buttons.get_hint, () => void askHint(), { class: 'primary' });
  const hintText = h('p', { 'data-testid': 'hint-text' }, '');
  const hintLevel = h('p', { class: 'hint-level muted' }, '');
  const hintNote = h('p', { class: 'muted hint-note' }, '');
  const playHintBtn = button(copy.buttons.play_hint, () => { const m = hintState?.shown?.move; if (m && session) session.submit(m); });
  const hintBox = h('div', { class: 'hint card', 'data-testid': 'hint', hidden: '' }, hintLevel, hintText, hintNote, playHintBtn);
  const coachStatus = h('p', { class: 'status', 'aria-live': 'polite' }, '');
  const flagBox = h('p', { class: 'notice blunder', 'data-testid': 'blunder', role: 'alert', hidden: '' }, '');
  const coachPanel = h('div', { class: 'coach-panel' }, coachName, hintBtn, coachStatus, hintBox, flagBox);
  hintBtn.disabled = true;

  async function askHint() {
    const s = session;
    if (!s || !coach || s.status !== 'human') return;
    const fenNow = s.board.fen();
    const level = (hintState && hintState.fen === fenNow ? Math.min(3, hintState.level + 1) : 1) as HintLevel;
    if (hintState && hintState.fen === fenNow && hintState.level === 3 && hintState.shown) { coachStatus.textContent = copy.coach.deepest; return; }
    hintState = { fen: fenNow, level, shown: null, busy: true };
    render();
    const last = s.moves[s.moves.length - 1];
    const shown = await coach.hint(fenNow, s.board.history(), level, last ? { uci: last.uci, san: last.san } : null);
    if (disposed || !hintState || hintState.fen !== fenNow || hintState.level !== level) return;
    hintState = { fen: fenNow, level, shown, busy: false };
    render();
  }

  function checkFlag(s: Session) {
    // after each of your moves the coach looks for a blunder (code finds it; the coach words it)
    if (!coach || human === null) return;
    const humanBy = human === 'w' ? 'white' : 'black';
    if (flagState && !s.moves.some((m) => m.ply === flagState!.ply && m.uci === flagState!.uci)) flagState = null; // undone
    const mine = s.moves.filter((m) => m.by === humanBy);
    const lastMine = mine[mine.length - 1];
    if (!lastMine || lastMine.ply <= checkedPly) { checkedPly = Math.min(checkedPly, lastMine?.ply ?? 0); return; }
    checkedPly = lastMine.ply;
    flagState = null; // a flag belongs to the move it was about
    const after = new Board(lastMine.fenBefore); after.play(lastMine.uci);
    const history = s.moves.slice(0, lastMine.ply).map((m) => m.san);
    const ply = lastMine.ply; const uci = lastMine.uci;
    void coach.flag(lastMine.fenBefore, uci, after.fen(), history).then((f) => {
      if (disposed || !f || !session || !session.moves.some((m) => m.ply === ply && m.uci === uci)) return;
      flagState = { ply, uci, text: f.text, source: f.source };
      render();
    });
  }

  function renderCoach(s: Session) {
    const fenNow = s.board.fen();
    if (hintState && hintState.fen !== fenNow) hintState = null;
    const humanTurn = s.status === 'human';
    hintBtn.disabled = !coach || !humanTurn || !!hintState?.busy;
    coachStatus.textContent = hintState?.busy ? copy.coach.thinking : '';
    const shown = hintState?.shown;
    hintBox.hidden = !shown;
    if (shown) {
      hintBox.dataset.level = String(shown.level);
      hintBox.dataset.source = shown.source;
      hintBox.dataset.state = shown.source === 'coach' ? 'verified_hint' : shown.source === 'fallback' ? 'rejected_hint' : 'hint';
      if (shown.move) hintBox.dataset.move = shown.move; else delete hintBox.dataset.move;
      hintLevel.textContent = copy.coach[`level_${shown.level}`];
      hintText.textContent = shown.text;
      hintNote.textContent = shown.source === 'coach' ? copy.coach.verified : shown.source === 'fallback' ? copy.coach.rejected : copy.coach.from_rules;
      playHintBtn.hidden = !shown.move;
      playHintBtn.disabled = !humanTurn;
    }
    flagBox.hidden = !flagState;
    if (flagState) { flagBox.textContent = fill(copy.coach.blunder, { text: flagState.text }); flagBox.dataset.source = flagState.source; }
  }

  // pick the players (A35): any change starts a new game with the chosen players
  const pick = (k: string, v: string) => go({ [k]: v });
  const picks = h('div', { class: 'picks', 'data-testid': 'picks' }, ...(playing
    ? [
      pickField('pick-opponent', copy.game.opponent, playerGroups(), specs[human === 'w' ? 'b' : 'w'], label, (v) => pick('opponent', v), seatAbout),
      pickField('pick-side', copy.game.you_play, [['', ['w', 'b']]], human, (c) => (c === 'w' ? copy.game.white : copy.game.black), (v) => pick('human', v)),
      ...(mode === 'guided' ? [pickField('pick-coach', copy.coach.pick, coachGroups(), coachSpec, coachLabel, (v) => pick('coach', v))] : []),
    ]
    : [
      pickField('pick-white', copy.game.white, playerGroups(), specs.w, label, (v) => pick('white', v), seatAbout),
      pickField('pick-black', copy.game.black, playerGroups(), specs.b, label, (v) => pick('black', v), seatAbout),
    ]));
  const side = h('div', { class: 'side' }, picks, status, notice, result, mode === 'guided' ? coachPanel : '', controls, playing ? typed : '', movesPanel, h('div', { class: 'actions' }, pgnBtn), how);
  root.append(title, h('div', { class: 'game-layout' }, h('div', { class: 'board-wrap' }, board.el, evalBar.el), side));

  // a finished game (including a resignation or an agreed draw) is kept on this device (D8, A25)
  let saved = false;
  async function saveGame(s: Session) {
    const game = s.toRecord();
    const modeMeta = [game.metadata.white, game.metadata.black].map((m) => (m as Record<string, unknown>).move_mode).find(Boolean) as MoveMode | undefined;
    const settings = { mode: modeMeta ?? ('human' as const), white: specs.w, black: specs.b };
    const created = new Date().toISOString();
    try {
      await saveResult({ kind: 'game', id: `game-${created}-${Math.random().toString(36).slice(2, 8)}`, created, view: mode, settings, game, fingerprint: await fingerprintOf({ settings, game }), complete: true });
    } catch { /* storage full or unavailable: the game still shows; nothing else depends on it */ }
  }

  function render() {
    if (disposed) return;
    const s = session;
    const b = s?.board ?? new Board(fen);
    const last = s?.moves[s.moves.length - 1];
    const plies = s ? s.moves.filter((m) => m.by !== 'opening').length : 0;
    board.render({ grid: b.grid(), fen: b.fen(), plies, turn: b.turn(), interactive: !!s && s.status === 'human', lastMove: last?.uci, check: b.inCheck() ? kingSquare(b) : null, legal: s?.status === 'human' ? b.legal().map((m) => m.uci) : [] });
    if (!s) return;
    // a finished game shows its result; mate or stalemate on the board counts even before the session says so
    const noMoves = b.legal().length === 0;
    const ended = s.over && s.termination !== 'none' ? s.result : noMoves ? (b.inCheck() ? (b.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2') : null;
    if (b.fen() !== evalBar.el.dataset.fen || (ended && evalBar.el.dataset.state !== 'over')) evalBar.update(b.fen(), s.moves.map((m) => m.uci), ended);
    const turnAttr = s.status === 'human' ? 'human' : s.status === 'thinking' ? 'model' : s.status === 'paused' ? 'paused' : s.status === 'over' ? 'over' : s.status === 'error' ? 'error' : 'ready';
    status.dataset.turn = turnAttr;
    status.textContent = s.status === 'human' ? copy.game.your_turn : s.status === 'thinking' ? copy.game.thinking : s.status === 'paused' ? copy.game.paused : s.status === 'idle' ? copy.game.ready_watch : '';
    const n = s.lastNotice;
    if (n?.kind === 'model_error') showDetail(n.detail);
    notice.textContent = (n?.kind === 'model_error' ? copy.game.load_failed : n?.kind === 'illegal' ? copy.game.illegal : n?.kind === 'draw_accepted' ? copy.game.draw_accepted : n?.kind === 'draw_declined' ? copy.game.draw_declined : '') || coachNotice;
    if (s.over && s.termination !== 'none') {
      if (!saved) { saved = true; void saveGame(s); }
      result.hidden = false;
      result.dataset.result = s.result;
      const winner = s.result === '1-0' ? 0 : s.result === '0-1' ? 1 : -1;
      const names = [copy.game.white, copy.game.black];
      const humanWon = playing && winner === (human === 'w' ? 0 : 1);
      result.dataset.termination = s.termination;
      const line = fill(copy.result[s.termination as keyof typeof copy.result] ?? s.termination, { winner: winner >= 0 ? names[winner] : '', loser: winner >= 0 ? names[1 - winner] : '' });
      const headline = s.termination === 'checkmate' && humanWon ? copy.states.success.title : s.termination === 'forfeit_illegal' ? copy.game.forfeit_title : line;
      if (result.dataset.shown !== s.termination) {
        result.dataset.shown = s.termination;
        result.replaceChildren(h('p', { class: 'headline' }, headline), headline === line ? '' : h('p', {}, line), h('div', { class: 'actions' }, button(copy.buttons.new_game, newGame)));
      }
    }
    undoBtn.disabled = !s.canUndo();
    drawBtn.disabled = resignBtn.disabled = s.over;
    for (const x of [undoBtn, drawBtn, resignBtn]) x.hidden = s.over;
    input.disabled = s.status !== 'human';
    typed.hidden = s.over;
    startBtn.disabled = false;
    pauseBtn.textContent = s.isPaused ? copy.buttons.resume : copy.buttons.pause;
    pauseBtn.disabled = stepBtn.disabled = s.over || !startBtn.hidden;
    pgnBtn.hidden = s.moves.length === 0;
    if (mode === 'guided') { checkFlag(s); renderCoach(s); }
    renderMoves(s);
  }

  /** "3. Bc4" or "3… Nf6" */
  function moveText(s: Session, m: Session['moves'][number]): string {
    const no = Math.floor((m.ply + (s.startFen.split(' ')[1] === 'b' ? 1 : 0) + 1) / 2);
    return `${m.by === 'white' ? `${no}.` : `${no}…`} ${m.san}`;
  }

  function renderMoves(s: Session) {
    const items = s.moves.filter((m) => m.by !== 'opening');
    const lastItem = items[items.length - 1];
    movesSummary.textContent = lastItem ? fill(copy.game.moves_count, { n: items.length, last: moveText(s, lastItem) }) : copy.game.moves;
    while (list.children.length > items.length) list.lastElementChild!.remove();
    items.forEach((m, i) => {
      const li = list.children[i] as HTMLElement | undefined;
      if (li && li.dataset.uci === m.uci && li.dataset.ply === String(m.ply)) return;
      const sideColor: Color = m.by === 'white' ? 'w' : 'b';
      const next = h('li', { 'data-uci': m.uci, 'data-ply': String(m.ply), 'data-side': sideColor },
        h('span', { class: 'mv' }, moveText(s, m)));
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
      if (mode === 'guided') {
        try {
          coach = await loadCoach(coachSpec, (p) => { if (!disposed) status.textContent = p.phase === 'download' ? fill(copy.game.loading_model, { model: coachLabel(coachSpec), pct: Math.floor((100 * p.loaded) / Math.max(1, p.total)) }) : fill(copy.coach.loading, { coach: coachLabel(coachSpec) }); });
        } catch (e) {
          // fail closed, visibly: the coach model did not load, so hints come from board rules
          coach = rulesCoach(copy.coach.rules);
          coachName.textContent = fill(copy.coach.coach_label, { coach: copy.coach.rules });
          coachNotice = notice.textContent = copy.coach.coach_failed;
          showDetail(String((e as Error)?.message ?? e));
        }
      }
    } catch (e) {
      if (disposed) return;
      status.dataset.turn = 'error';
      status.textContent = '';
      const code = e instanceof ModelLoadError ? e.code : 'unknown';
      notice.dataset.error = code;
      notice.textContent = code === 'checksum' ? copy.game.checksum : code === 'out_of_memory' ? copy.game.out_of_memory : code === 'engine_file' ? copy.game.engine_damaged : copy.game.load_failed;
      showDetail(String((e as Error)?.message ?? e));
      result.hidden = false;
      result.replaceChildren(h('div', { class: 'actions' }, button(copy.buttons.new_game, newGame)));
      return;
    }
    if (disposed) return;
    const seat = (spec: string, seed: number): Seat => (spec === 'human' ? { kind: 'human' } : { kind: 'player', player: seats.get(spec)!.make(seed) });
    const counted = [...seats.values()].map((x) => x.threads).filter((x): x is number => x !== null);
    if (counted.length) {
      const n = counted[0];
      threads.dataset.threads = String(n);
      threads.textContent = n > 1 ? fill(copy.how.threads_many, { n }) : copy.how.threads_one;
    }
    const seed = Number(params.get('seed') ?? Date.now() % 100000);
    const runMeta = mode === 'guided' && coach ? { coach: coach.id, coach_kind: coach.kind, coach_prompt: coach.kind === 'model' ? COACH_PROMPT_VERSION : coach.kind === 'move-model' ? 'move+facts' : 'rules' } : undefined;
    session = new Session({ white: seat(specs.w, seed), black: seat(specs.b, seed + 500), startFen: fen, moves, speed, runMeta, onChange: render, minReplyMs: REPLY_PAUSE_MS });
    if (playing) void session.run();
    render();
  }
  /** raw reasons stay off the main screen (PERSONALITY §9): the console and How this works */
  function showDetail(detail: string) {
    if (errorDetail.dataset.detail === detail) return;
    errorDetail.dataset.detail = detail;
    errorDetail.textContent = fill(copy.how.error, { detail });
    errorDetail.hidden = false;
    console.warn('[pawnstorm]', detail);
  }
  /** a fresh game with the same players: drops any preset moves or position from the address */
  function newGame() { go({}); }
  /** a new game: the same address with the changes, without preset moves, position or seed */
  function go(changes: Record<string, string>) {
    const p = new URLSearchParams(params);
    for (const k of ['moves', 'fen', 'seed']) p.delete(k);
    for (const [k, v] of Object.entries(changes)) p.set(k, v);
    const next = `#${location.hash.slice(1).split('?')[0]}?${p.toString()}`;
    if (location.hash === next) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = next;
  }
  void start();
  return { el: root, dispose() { disposed = true; session?.stop(); evalBar.dispose(); } };
}

/** a preset's pinned file for How this works */
function seatFile(spec: string): string {
  if (ENGINE_SEAT.test(spec)) return ` · ${fill(copy.how.model_file, { file: GAMBIT.network })} · ${fill(copy.how.sha256, { sha: GAMBIT.sha256 })}`;
  const p = spec.startsWith('preset:') ? getPreset(spec.slice(7)) : undefined;
  return p ? ` · ${fill(copy.how.model_file, { file: p.file.file })}` : '';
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
