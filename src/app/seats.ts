// A seat in a game: `human`, `preset:<id>` (bundled, pinned), `user:<id>` (added by the user,
// unverified), `ladder:L0`..`L3` (the built-in bots) or `engine:gambit` (the built-in engine, D17).
// Any model can take any seat.
import { getPreset, makePresetPlayer, deviceString, isChessTrained } from '../players/preset';
import { makeModelPlayer } from '../players/model-player';
import { makeLadderPlayer } from '../players/ladder-player';
import { limits } from '../players/preset';
import type { LadderLevel } from '../players/ladder';
import type { Player } from '../players/types';
import type { IllegalPolicy, MoveMode } from '../game/types';
import { loadPreset, ModelLoadError, type LoadProgress } from './models';
import { getUserModel, loadUserModel, USER_PREFIX } from './user-models';
import copy from '../copy.json';
import { ENGINE_SEAT, EngineFileError, engineBudget, engineLevel } from '../players/gambit/pin';
import { fill } from './dom';
import { COACH_PROMPT_VERSION, COACH_SAMPLING, modelCoach, moveCoach, rulesCoach, type Coach } from '../coach/coach';

export interface LoadedSeat { label: string; threads: number | null; make(seed: number): Player }

/** test builds only: names of the scripted fixture seats (src/test-hooks/fixtures.ts) */
export const fixtureLabels = new Map<string, string>();
/** test builds only: fixture seats the arena offers (the ?ui-state= hook fills it) */
export const arenaFixtures: string[] = [];

export function seatLabel(spec: string, you: string): string {
  if (spec === 'human') return you;
  if (__TEST_HOOKS__ && fixtureLabels.has(spec)) return fixtureLabels.get(spec)!;
  if (spec.startsWith(USER_PREFIX)) return getUserModel(spec.slice(USER_PREFIX.length))?.name ?? spec.slice(USER_PREFIX.length);
  if (/^ladder:L[0-3]$/.test(spec)) return copy.bots[spec.slice(7) as LadderLevel].name;
  if (ENGINE_SEAT.test(spec)) {
    const level = engineLevel(spec);
    return level ? fill(copy.game.engine_level, { engine: copy.how.engine_seat, level: copy.game[`level_${level}`] }) : copy.how.engine_seat;
  }
  return getPreset(spec.replace(/^preset:/, ''))?.profile.name ?? spec.replace(/^preset:/, '');
}

/** one plain line on what a player is like, shown under the list it was picked from (A38) */
export function seatAbout(spec: string): string {
  if (/^ladder:L[0-3]$/.test(spec)) return copy.bots[spec.slice(7) as LadderLevel].about;
  if (ENGINE_SEAT.test(spec)) return copy.about[`engine_${engineLevel(spec) ?? 'strong'}`];
  if (spec.startsWith(USER_PREFIX)) return copy.about.yours;
  if (spec.startsWith('preset:')) return isChessTrained(spec.slice(7)) ? copy.about.chess : copy.about.experimental;
  return '';
}

/** games use the casual illegal-move policy and each model's own move mode; benchmarks pass their own */
export async function loadSeat(spec: string, onProgress: (p: LoadProgress) => void, o: { policy?: IllegalPolicy; mode?: MoveMode } = {}): Promise<LoadedSeat> {
  const policy = o.policy ?? 'casual';
  const common = { appVersion: __APP_VERSION__, device: deviceString() };
  if (__TEST_HOOKS__ && spec.startsWith('fixture:')) return (await import('../test-hooks/fixtures')).fixtureSeat(spec, policy);
  if (/^ladder:L[0-3]$/.test(spec)) {
    const level = spec.slice(7) as LadderLevel;
    return { label: seatLabel(spec, ''), threads: null, make: (seed) => makeLadderPlayer(level, seed) };
  }
  if (ENGINE_SEAT.test(spec)) {
    const { loadEngine } = await import('../players/gambit/browser');
    const make = await loadEngine(copy.game.engine_damaged).catch((e: unknown) => {
      throw e instanceof EngineFileError ? new ModelLoadError('engine_file', e.message) : e;
    });
    // max uses up to four threads when the page can share memory between them (cross-origin isolated)
    const budget = engineBudget(spec, navigator.hardwareConcurrency || 1, typeof SharedArrayBuffer === 'function' && crossOriginIsolated);
    return { label: seatLabel(spec, ''), threads: budget.threads, make: () => make(budget) };
  }
  if (spec.startsWith(USER_PREFIX)) {
    const id = spec.slice(USER_PREFIX.length);
    const { profile, runtime } = await loadUserModel(id, (phase) => onProgress({ phase, loaded: 0, total: 1 }));
    const src = profile.source;
    const model = {
      id: `${USER_PREFIX}${profile.id}`, name: profile.name, verified: false, quant: 'unknown',
      file: src.type === 'hf' ? src.url : src.type === 'file' ? src.name : src.type === 'endpoint' ? `${src.url}#${src.model}` : '',
      sha256: src.type === 'hf' || src.type === 'file' ? src.sha256 : '',
    };
    const info = runtime.info();
    return {
      label: profile.name, threads: info.runtime === 'endpoint' ? null : info.threads,
      make: (seed) => makeModelPlayer({
        model, runtime, sampling: profile.sampling, contextLength: profile.contextLength, mode: o.mode ?? profile.defaultMoveMode,
        policy, maxRetries: limits.maxRetries, answerTimeoutMs: limits.answerTimeoutMs, seed, promptHistory: profile.promptHistory, ...common,
      }),
    };
  }
  const id = spec.replace(/^preset:/, '');
  const { preset, runtime } = await loadPreset(id, onProgress);
  return { label: preset.file.id, threads: runtime.info().threads, make: (seed) => makePresetPlayer(preset, runtime, { policy, mode: o.mode, seed, ...common }) };
}


export function coachLabel(spec: string): string {
  if (spec === 'rules') return copy.coach.rules;
  if (__TEST_HOOKS__ && fixtureLabels.has(spec)) return fixtureLabels.get(spec)!;
  if (spec.startsWith(USER_PREFIX)) return getUserModel(spec.slice(USER_PREFIX.length))?.name ?? spec.slice(USER_PREFIX.length);
  return getPreset(spec.replace(/^preset:/, ''))?.profile.name ?? spec.replace(/^preset:/, '');
}

/** The coach for guided mode: `rules` (deterministic hints), `preset:<id>` or `user:<id>`. */
export async function loadCoach(spec: string, onProgress: (p: LoadProgress) => void): Promise<Coach> {
  if (spec === 'rules') return rulesCoach(copy.coach.rules);
  if (__TEST_HOOKS__ && spec.startsWith('fixture:')) return (await import('../test-hooks/fixtures')).fixtureCoach(spec);
  const o = { sampling: COACH_SAMPLING, timeoutMs: limits.answerTimeoutMs };
  if (spec.startsWith(USER_PREFIX)) {
    const { runtime } = await loadUserModel(spec.slice(USER_PREFIX.length), (phase) => onProgress({ phase, loaded: 0, total: 1 }));
    return modelCoach(spec, coachLabel(spec), runtime, o);
  }
  const { preset, runtime } = await loadPreset(spec.replace(/^preset:/, ''), onProgress);
  if (preset.profile.protocol === 'chess-tokens') {
    // a chess-token model picks moves but writes no sentences: its moves, explained from board facts
    return moveCoach(spec, coachLabel(spec), makePresetPlayer(preset, runtime, { policy: 'casual', seed: 1, appVersion: __APP_VERSION__, device: deviceString() }));
  }
  return modelCoach(spec, coachLabel(spec), runtime, o);
}

export { COACH_PROMPT_VERSION };
export { ModelLoadError };
