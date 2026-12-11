// The built-in engine's pin (plan D17, A34): which network the app ships, checked before every load.
// Kept apart from the engine code so screens can name the engine without loading it.
export const GAMBIT = {
  seat: 'engine:gambit',
  network: 'gambit-n4r2.bin',
  size: 857_748,
  sha256: '3869c18c134cf05ee5be5b5e4ddfd89aff8a177258a92f6d90aa6dfa5f5aa206',
  /** positions searched per move in play: under half a second on the building host; not yet timed on a phone */
  nodes: 300_000,
  search: 'S4',
  license: 'MIT',
  source: 'github.com/gokuljeyapaul/gambit, models branch, engine/gambit-n4r2.bin',
} as const;

/** `engine:gambit` or `engine:gambit:<nodes>` (benchmarks and tests pick their own budget) */
export const ENGINE_SEAT = /^engine:gambit(?::(\d{3,8}))?$/;
export const engineNodes = (spec: string) => Number(ENGINE_SEAT.exec(spec)?.[1] ?? GAMBIT.nodes);

export class EngineFileError extends Error {}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/** Refuses a network that is not exactly the pinned file. `message` is the user-facing text. */
export async function checkNetwork(buf: ArrayBuffer, message: string): Promise<void> {
  if (buf.byteLength !== GAMBIT.size) throw new EngineFileError(`${message} (size ${buf.byteLength}, expected ${GAMBIT.size})`);
  const sha = hex(await crypto.subtle.digest('SHA-256', buf));
  if (sha !== GAMBIT.sha256) throw new EngineFileError(`${message} (sha256 ${sha}, expected ${GAMBIT.sha256})`);
}
