import { readFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '../..');
export function loadJson<T = unknown>(rel: string): T {
  return JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) as T;
}
export interface PositionFixture {
  id: string; tags: string[]; fen: string; start_fen?: string; moves?: string[];
  legal_uci: string[]; legal_san: string[];
  outcome: { over: boolean; result: string; termination: string };
  greedy_best_uci: string[];
}
export const positions = loadJson<{ positions: PositionFixture[] }>('fixtures/positions/positions.json').positions;
export const perft = loadJson<{ positions: { id: string; fen: string; counts: Record<string, number> }[] }>('fixtures/positions/perft.json').positions;
export const mates = loadJson<{ positions: { id: string; fen: string; mate_in: number; solutions_uci: string[] }[] }>('fixtures/positions/mates.json').positions;
export const openings = loadJson<{ openings: { id: string; name: string; moves: string[]; fen: string }[] }>('fixtures/openings.json').openings;
export interface ReplyCase { id: string; kind: string; fen: string; reply: string; expect: { ok: boolean; san?: string; error?: string }; reason_contains?: string; }
export const replies = loadJson<{ cases: ReplyCase[] }>('fixtures/replies/replies.json').cases;
