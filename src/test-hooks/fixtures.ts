// TEST BUILD ONLY (vite --mode test): scripted seats and coaches for the ?ui-state= hook (A31), so
// every listed state can be shown without waiting on a real model. Absent from the production build
// (A26): seats.ts reaches this module only under __TEST_HOOKS__.
import type { Runtime } from '../runtimes/types';
import type { Player } from '../players/types';
import type { IllegalPolicy } from '../game/types';
import { makeModelPlayer } from '../players/model-player';
import { makeLadderPlayer } from '../players/ladder-player';
import { modelCoach, moveCoach, type Coach } from '../coach/coach';
import { ModelLoadError } from '../app/models';
import type { LoadedSeat } from '../app/seats';
import { fixtureLabels } from '../app/seats';

/** fixture seats and coaches, by spec, with the names they show */
export const FIXTURES: Record<string, string> = {
  'fixture:silent': 'Sleepy bot',
  'fixture:garbage': 'Chaos bot',
  'fixture:oom': 'Huge model',
  'fixture:honest': 'Honest coach',
  'fixture:liar': 'Fibbing coach',
};
export function registerFixtures() { for (const [k, v] of Object.entries(FIXTURES)) fixtureLabels.set(k, v); }

function scripted(reply: () => string): Runtime {
  return {
    info: () => ({ runtime: 'fixture', runtimeVersion: '0', threads: 1, multithread: false, nCtx: 2048, nCtxTrain: 2048, supportsGrammar: false, chatTemplate: null }),
    chat: async () => ({ text: reply(), finish: 'stop', latencyMs: 5 }),
    countTokens: async (ms) => ms.reduce((n, m) => n + Math.ceil(m.content.length / 4), 0),
    unload: async () => {},
  };
}
const identity = (id: string) => ({ id, name: FIXTURES[id] ?? id, file: 'fixture', sha256: '', quant: 'none', verified: false });

export async function fixtureSeat(spec: string, policy: IllegalPolicy): Promise<LoadedSeat> {
  if (spec === 'fixture:oom') throw new ModelLoadError('out_of_memory', 'RangeError: Array buffer allocation failed');
  if (spec === 'fixture:silent') {
    const silent: Player = { id: spec, kind: 'model', metadata: () => ({ model_id: spec }), propose: () => new Promise(() => {}) };
    return { label: FIXTURES[spec], threads: null, make: () => silent };
  }
  if (spec === 'fixture:garbage') {
    // every answer is unreadable, and it plays under the benchmark policy, so it forfeits
    return {
      label: FIXTURES[spec], threads: null,
      make: (seed) => makeModelPlayer({ model: identity(spec), runtime: scripted(() => 'I like turtles.'), sampling: { temperature: 0, top_p: 1, seed: 1, max_tokens: 16 }, contextLength: 2048, mode: 'free', policy: policy === 'casual' ? 'benchmark' : policy, maxRetries: 2, answerTimeoutMs: 5000, appVersion: 'test', device: 'test', seed }),
    };
  }
  throw new ModelLoadError('unknown', `unknown fixture ${spec}`);
}

export async function fixtureCoach(spec: string): Promise<Coach> {
  // honest: a strong bot picks the move and the words come from board facts, so it passes the verifier
  if (spec === 'fixture:honest') return moveCoach(spec, FIXTURES[spec], makeLadderPlayer('L3', 1));
  // fibbing: it names a move at level 1, which the verifier rejects, so the hint falls back to rules
  if (spec === 'fixture:liar') return modelCoach(spec, FIXTURES[spec], scripted(() => '{"move": "Qh5", "text": "Play Qh5 and win at once."}'), { sampling: { temperature: 0, top_p: 1, seed: 1, max_tokens: 64 }, timeoutMs: 5000 });
  throw new ModelLoadError('unknown', `unknown fixture ${spec}`);
}
