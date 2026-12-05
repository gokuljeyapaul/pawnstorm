// TEST BUILD ONLY (vite --mode test): the ?ui-state= hook (A31). `#<path>?ui-state=<state>` puts a
// screen from docs/personality.json into one of its listed states, with real components: storage is
// seeded, the address gets the seats that state needs (fixture seats where a model would have to
// misbehave), the hook taps the UI like a person would, and once the state is on screen it sets
// body[data-ui-state]. Absent from the production build (A26): main.ts imports it only under
// __TEST_HOOKS__.
import openingsJson from '../../fixtures/openings.json';
import puzzlesText from '../../fixtures/puzzles.jsonl?raw';
import { registerFixtures } from './fixtures';
import { arenaFixtures } from '../app/seats';
import { makeLadderPlayer } from '../players/ladder-player';
import type { LadderLevel } from '../players/ladder';
import { runTournament, type TournamentSettings } from '../bench/tournament';
import { parsePuzzles, runPuzzles } from '../bench/puzzles';
import { saveResult } from '../bench/store';
import { fingerprintOf } from '../bench/fingerprint';
import type { GameRecord } from '../game/types';

const USER_MODELS = 'pawnstorm-user-models-v1';
const VISITED = 'pawnstorm:visited';
const SCHOLARS_MATE = 'e2e4,e7e5,f1c4,b8c6,d1h5,g8f6,h5f7';
const HF_LINK = 'https://huggingface.co/example/tiny-chess/resolve/main/tiny-chess.Q4_K_M.gguf';

const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
const params = new URLSearchParams(query);
const state = params.get('ui-state') ?? '';
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

function until(pred: () => boolean, ms = 25_000): Promise<void> {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => { if (pred()) resolve(); else if (Date.now() - t0 > ms) reject(new Error(`ui-state ${path} ${state}: timed out`)); else setTimeout(tick, 50); };
    tick();
  });
}
const setHash = (p: string, extra: Record<string, string>) => {
  const q = new URLSearchParams({ ...extra, 'ui-state': state });
  history.replaceState(null, '', `#${p}?${q.toString()}`);
};
const attr = (sel: string, name: string) => $(sel)?.getAttribute(name) ?? null;
const visible = (sel: string) => { const el = $(sel); return !!el && !el.closest('[hidden]') && el.getBoundingClientRect().height > 0; };
function fillInput(sel: string, value: string) {
  const el = $<HTMLInputElement>(sel)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const click = (sel: string) => $<HTMLElement>(sel)!.click();
const buttonNamed = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
}

// ---- seeded results for the leaderboard: real games between the ladder bots, played here
const ladder = (spec: string, seed: number) => makeLadderPlayer(spec.slice(7) as LadderLevel, seed);
const run = { app_version: __APP_VERSION__, device: 'test' };
async function seedTournament(): Promise<GameRecord> {
  const openings = (openingsJson as { openings: { id: string; name: string; moves: string[] }[] }).openings;
  const s: TournamentSettings = { players: ['ladder:L0', 'ladder:L1', 'ladder:L2'], gamesPerPair: 20, openings, openingStart: 0, seed: 7, maxPlies: 60, mode: 'listed', policy: 'benchmark' };
  const r = await runTournament(s, { makePlayer: async (spec, sd) => ladder(spec, sd), run });
  await saveResult(r);
  return r.games[0];
}
async function seedPuzzles() {
  const list = parsePuzzles(puzzlesText).filter((p) => p.ci);
  await saveResult(await runPuzzles('ci', list, 'ladder:L2', async (sd) => ladder('ladder:L2', sd), { seed: 1, mode: 'bot' }));
}
async function seedGame(game: GameRecord) {
  const settings = { mode: 'listed' as const, white: 'ladder:L0', black: 'ladder:L1' };
  const created = new Date().toISOString();
  await saveResult({ kind: 'game', id: `game-${created}`, created, view: 'watch', settings, game, fingerprint: await fingerprintOf({ settings, game }), complete: true });
}

/** before the first render: storage and the address */
export async function prepare(): Promise<void> {
  registerFixtures();
  if (path === '/' || path === '') {
    if (state === 'first_run') localStorage.removeItem(VISITED); else localStorage.setItem(VISITED, '1');
  } else if (path === '/play') {
    const seats: Record<string, Record<string, string>> = {
      human_turn: { opponent: 'ladder:L0', seed: '1' },
      model_thinking: { opponent: 'fixture:silent', moves: 'e2e4' },
      illegal_retry: { opponent: 'ladder:L0', seed: '1' },
      checkmate: { opponent: 'ladder:L0', moves: SCHOLARS_MATE },
      forfeit: { opponent: 'fixture:garbage', human: 'b' },
      out_of_memory: { opponent: 'fixture:oom' },
    };
    setHash('/play', seats[state] ?? {});
  } else if (path === '/coach') {
    const coach = state === 'verified_hint' ? 'fixture:honest' : state === 'rejected_hint' ? 'fixture:liar' : 'rules';
    setHash('/coach', { opponent: 'ladder:L0', coach, seed: '1' });
  } else if (path === '/models') {
    if (state === 'list') {
      localStorage.setItem(USER_MODELS, JSON.stringify([{
        id: 'my-server-model', name: 'My server model', source: { type: 'endpoint', url: 'http://localhost:11434', model: 'qwen2.5:0.5b' }, runtime: 'endpoint', chatTemplate: 'server',
        contextLength: 4096, sampling: { temperature: 0, top_p: 1, seed: 1, max_tokens: 48, retry_temperature: 0.8 }, promptProfile: 'v2', moveModes: ['free', 'listed'], defaultMoveMode: 'listed',
      }]));
    } else localStorage.removeItem(USER_MODELS);
    if (state === 'downloading') {
      // a Hugging Face download that starts and then stalls: the first part arrives, the rest never does
      const real = window.fetch.bind(window);
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (!url.startsWith('https://huggingface.co/example/')) return real(input, init);
        const range = new Headers(init?.headers).get('range') ?? '';
        if (!range.startsWith('bytes=0-')) return new Promise<Response>(() => {});
        const head = new Uint8Array(1024 * 1024); head.set([0x47, 0x47, 0x55, 0x46, 3, 0, 0, 0]);
        return Promise.resolve(new Response(head, { status: 206, headers: { 'content-range': `bytes 0-${head.length - 1}/240000000`, 'content-length': String(head.length) } }));
      };
    }
  } else if (path === '/arena') {
    if (state === 'running') arenaFixtures.push('fixture:silent');
  } else if (path === '/leaderboard') {
    await deleteDb('pawnstorm-results');
    if (state === 'ratings' || state === 'full') {
      const game = await seedTournament();
      if (state === 'full') { await seedPuzzles(); await seedGame(game); }
    }
  }
}

/** after the first render: tap through to the state, then mark it */
export async function drive(): Promise<void> {
  const humanTurn = () => attr('[data-testid=status]', 'data-turn') === 'human';
  switch (`${path || '/'} ${state}`) {
    case '/ default': await until(() => !!$('.home') && !$('[data-testid=welcome]')); break;
    case '/ first_run': await until(() => visible('[data-testid=welcome]')); break;
    case '/play human_turn': await until(humanTurn); break;
    case '/play model_thinking': await until(() => attr('[data-testid=status]', 'data-turn') === 'model'); break;
    case '/play illegal_retry':
      await until(humanTurn);
      fillInput('#type-move', 'e5');
      $<HTMLFormElement>('form.type-move')!.requestSubmit();
      await until(() => !!$('[data-testid=notice]')?.textContent);
      break;
    case '/play checkmate': await until(() => attr('[data-testid=result]', 'data-termination') === 'checkmate' && visible('[data-testid=result]')); break;
    case '/play forfeit': await until(() => attr('[data-testid=result]', 'data-termination') === 'forfeit_illegal' && visible('[data-testid=result]')); break;
    case '/play out_of_memory': await until(() => attr('[data-testid=notice]', 'data-error') === 'out_of_memory'); break;
    case '/coach hint': case '/coach verified_hint': case '/coach rejected_hint':
      await until(humanTurn);
      await until(() => !buttonNamed('Get a hint')?.disabled);
      buttonNamed('Get a hint').click();
      await until(() => attr('[data-testid=hint]', 'data-state') === state && visible('[data-testid=hint]'));
      break;
    case '/models empty': await until(() => attr('section.models', 'data-state') === 'empty'); break;
    case '/models list': await until(() => attr('section.models', 'data-state') === 'list'); break;
    case '/models downloading':
      $<HTMLDetailsElement>('details.add-panel')!.open = true;
      fillInput('#hf-url', HF_LINK);
      $<HTMLFormElement>('#hf-url')!.form!.requestSubmit();
      await until(() => attr('section.models', 'data-state') === 'downloading' && !!$('[data-testid=add-progress]')?.textContent);
      break;
    case '/models error':
      $<HTMLDetailsElement>('details.add-panel')!.open = true;
      fillInput('#hf-url', 'https://example.com/model.gguf');
      $<HTMLFormElement>('#hf-url')!.form!.requestSubmit();
      await until(() => attr('section.models', 'data-state') === 'error');
      break;
    case '/arena empty': await until(() => attr('[data-testid=arena-status]', 'data-state') === 'idle'); break;
    case '/arena running': case '/arena results': {
      const want = state === 'running' ? ['ladder:L0', 'fixture:silent'] : ['ladder:L0', 'ladder:L1'];
      for (const box of document.querySelectorAll<HTMLInputElement>('input[name=player]')) box.checked = want.includes(box.value);
      fillInput('#games-per-pair', '2');
      fillInput('#max-plies', state === 'running' ? '200' : '20');
      click('[data-testid=arena-start]');
      await until(() => attr('[data-testid=arena-status]', 'data-state') === (state === 'running' ? 'running' : 'done') && !!$('[data-testid=progress]')?.textContent, 60_000);
      break;
    }
    case '/leaderboard empty': await until(() => visible('[data-testid=board-empty]')); break;
    case '/leaderboard ratings': case '/leaderboard full': await until(() => !!$('[data-testid=leaderboard] tr[data-player]')); break;
    default: throw new Error(`no ui-state ${state} for ${path}`);
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  document.body.dataset.uiState = state;
}
