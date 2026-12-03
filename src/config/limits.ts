// config/limits.json (D11): validated at startup; an out-of-range value is refused, never clamped.
export interface Limits {
  maxModelFileBytes: number;
  phoneWarnBytes: number;
  answerTokenBudget: number;
  answerTimeoutMs: number;
  maxRetries: number;
  maxPlies: number;
  historyMinMoves: number;
}

const RANGES: Record<keyof Limits, [number, number]> = {
  maxModelFileBytes: [1, 4 * 1024 ** 3],
  phoneWarnBytes: [1, 4 * 1024 ** 3],
  answerTokenBudget: [8, 1024],
  answerTimeoutMs: [1000, 600_000],
  maxRetries: [0, 5],
  maxPlies: [20, 1000],
  historyMinMoves: [0, 200],
};

export function validateLimits(raw: unknown): { ok: true; limits: Limits } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, errors: ['limits.json must be an object'] };
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(k in RANGES)) errors.push(`${k}: unknown key`);
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = o[k];
    if (v === undefined) errors.push(`${k}: missing`);
    else if (typeof v !== 'number' || !Number.isInteger(v)) errors.push(`${k}: must be an integer`);
    else if (v < lo || v > hi) errors.push(`${k}: ${v} is outside ${lo}..${hi}`);
  }
  if (!errors.length && (o.phoneWarnBytes as number) > (o.maxModelFileBytes as number)) errors.push('phoneWarnBytes: must not exceed maxModelFileBytes');
  return errors.length ? { ok: false, errors } : { ok: true, limits: o as unknown as Limits };
}

/** Throws with every problem listed: the app refuses to start on bad limits. */
export function loadLimits(raw: unknown): Limits {
  const r = validateLimits(raw);
  if (!r.ok) throw new Error(`config/limits.json refused: ${r.errors.join('; ')}`);
  return r.limits;
}
