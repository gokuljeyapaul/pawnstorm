// The built-in engine's pin (plan D17, A34): which network the app ships, checked before every load.
// Kept apart from the engine code so screens can name the engine without loading it.
export const GAMBIT = {
  seat: 'engine:gambit',
  network: 'gambit-g20-r1.bin',
  size: 1_710_740,
  sha256: '4a8bb8ad76428f304925dbd0b3f4ae1d37a14c7f69b62843192acf5c568c4dd9',
  /** positions searched per move in play: about a second on the building host (a median 1.06 s with G18, the same size); not yet timed on a phone */
  nodes: 300_000,
  search: 'S4',
  license: 'MIT',
  source: 'github.com/gokuljeyapaul/gambit, models branch, engine/gambit-g20-r1.bin',
} as const;

/** The engine's levels (A36). easy, medium and strong search a fixed number of positions per move, so
 *  their games repeat exactly (the arena uses only these); max thinks for a fixed time per move on up
 *  to four threads when the page can share memory between threads, which is stronger but not repeatable. */
export type Level = 'easy' | 'medium' | 'strong' | 'max';
export const LEVELS: Record<Level, { nodes: number; timeMs: number | null; threaded: boolean }> = {
  easy: { nodes: 1_000, timeMs: null, threaded: false },
  medium: { nodes: 20_000, timeMs: null, threaded: false },
  strong: { nodes: GAMBIT.nodes, timeMs: null, threaded: false },
  max: { nodes: 1_000_000_000, timeMs: 2_000, threaded: true },
};
/** the seats the player lists offer, weakest first; `engine:gambit` is strong */
export const ENGINE_LEVEL_SEATS = ['engine:gambit:easy', 'engine:gambit:medium', GAMBIT.seat, 'engine:gambit:max'];
export const REPEATABLE_ENGINE_SEATS = ENGINE_LEVEL_SEATS.slice(0, 3);

/** `engine:gambit[:easy|medium|strong|max]`, or `engine:gambit:<nodes>` (benchmarks and tests pick their own budget) */
export const ENGINE_SEAT = /^engine:gambit(?::(easy|medium|strong|max|\d{3,8}))?$/;

/** the level a seat names: strong when none is given, null for a bare node budget */
export function engineLevel(spec: string): Level | null {
  const x = ENGINE_SEAT.exec(spec)?.[1];
  return x === undefined ? 'strong' : /^\d+$/.test(x) ? null : (x as Level);
}

export interface Budget { level: Level | null; nodes: number; timeMs: number | null; threads: number }

/** what a seat searches per move; `cores` and `shared` (memory shared between threads) decide max's threads */
export function engineBudget(spec: string, cores: number, shared: boolean): Budget {
  const level = engineLevel(spec);
  if (!level) return { level, nodes: Number(ENGINE_SEAT.exec(spec)![1]), timeMs: null, threads: 1 };
  const l = LEVELS[level];
  return { level, nodes: l.nodes, timeMs: l.timeMs, threads: l.threaded && shared ? Math.max(1, Math.min(4, cores - 1)) : 1 };
}

export class EngineFileError extends Error {}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** Refuses a network that is not exactly the pinned file. `message` is the user-facing text. */
export async function checkNetwork(buf: ArrayBuffer, message: string): Promise<void> {
  if (buf.byteLength !== GAMBIT.size) throw new EngineFileError(`${message} (size ${buf.byteLength}, expected ${GAMBIT.size})`);
  const sha = hex(await crypto.subtle.digest('SHA-256', buf));
  if (sha !== GAMBIT.sha256) throw new EngineFileError(`${message} (sha256 ${sha}, expected ${GAMBIT.sha256})`);
}
