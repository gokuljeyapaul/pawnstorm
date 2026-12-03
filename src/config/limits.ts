export interface Limits {
  maxModelFileBytes: number;
  phoneWarnBytes: number;
  answerTokenBudget: number;
  answerTimeoutMs: number;
  maxRetries: number;
  maxPlies: number;
  historyMinMoves: number;
}

export function validateLimits(_raw: unknown): { ok: true; limits: Limits } | { ok: false; errors: string[] } {
  return { ok: true, limits: _raw as Limits };
}
