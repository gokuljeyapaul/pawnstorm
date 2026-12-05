// Result fingerprints (A20, UC09): a sha256 over every recorded setting and the moves and results
// they produced. Timings are left out, so re-running the same benchmark with the same model file,
// settings and seed at temperature 0 gives the same fingerprint; changing any setting changes it.
import type { GameRecord } from '../game/types';

/** keys whose values are measurements of time, not settings or outcomes */
const TIMING = new Set(['latencyMs', 'wall_ms', 'ms', 'date', 'created']);

/** JSON with object keys sorted at every level (undefined values dropped, as JSON does) */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x === undefined ? null : x)).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}

function strip(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(strip);
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k]) => !TIMING.has(k)).map(([k, x]) => [k, strip(x)]));
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** the settings, then per game: players, start, opening, every move (with each model attempt's raw reply), result and all metadata except timings */
export async function resultFingerprint(settings: unknown, games: GameRecord[]): Promise<string> {
  const body = games.map((g) => strip({
    white: g.white, black: g.black, startFen: g.startFen, opening: g.opening, result: g.result, termination: g.termination,
    moves: g.moves.map((m) => ({ uci: m.uci, by: m.by, flagged: m.flagged, attempts: m.attempts?.map((a) => ({ raw: a.raw, ok: a.parse.ok, temperature: a.temperature, seed: a.seed })) })),
    forfeit: g.forfeit ? { by: g.forfeit.by, attempts: g.forfeit.attempts.map((a) => a.raw) } : undefined,
    metadata: g.metadata,
  }));
  return sha256Hex(canonical({ settings: strip(settings), games: body }));
}

/** sha256 of any recorded object, timings left out */
export async function fingerprintOf(v: unknown): Promise<string> { return sha256Hex(canonical(strip(v))); }
