// Model profiles (D4): one schema for the bundled presets in config/models.json and for models the
// user adds. A bad profile is refused with every reason listed; a move mode the runtime cannot do
// is reported as unsupported for that model and never silently swapped for another (A15).
import type { MoveMode } from '../game/types';

/** Runtimes the app has. `grammar`: can restrict decoding to legal moves (D6 `constrained`). */
export const RUNTIMES: Record<string, { grammar: boolean; sources: string[] }> = {
  wllama: { grammar: true, sources: ['preset', 'hf', 'file'] },
  endpoint: { grammar: false, sources: ['endpoint'] },
};
const MODES: MoveMode[] = ['free', 'listed', 'constrained'];
const KEYS = ['id', 'name', 'source', 'runtime', 'chatTemplate', 'contextLength', 'sampling', 'promptProfile', 'moveModes', 'defaultMoveMode', 'protocol', 'chatTemplateKwargs', 'promptHistory'];
const REQUIRED = KEYS.slice(0, 10);

export type ProfileSource =
  | { type: 'preset'; manifestId: string }
  | { type: 'hf'; url: string; sha256: string; size: number }
  | { type: 'file'; name: string; sha256: string; size: number }
  | { type: 'endpoint'; url: string; model: string };

export interface ProfileSampling { temperature: number; top_p: number; seed: number; max_tokens: number; retry_temperature?: number }
export interface ModelProfile {
  id: string; name: string; source: ProfileSource; runtime: string; chatTemplate: string; contextLength: number;
  sampling: ProfileSampling; promptProfile: string; moveModes: MoveMode[]; defaultMoveMode: MoveMode;
  protocol?: 'chat' | 'chess-tokens'; chatTemplateKwargs?: Record<string, unknown>;
  /** the moves so far in the prompt: all of them (default) or none (the FEN alone is the full position) */
  promptHistory?: PromptHistory;
}
export type PromptHistory = 'full' | 'none';
export type ProfileResult = { ok: true; profile: ModelProfile; unsupportedModes: MoveMode[] } | { ok: false; errors: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isInt = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const SHA = /^[0-9a-f]{64}$/;

function sourceErrors(s: unknown): string[] {
  if (!isObj(s)) return ['source: must be an object'];
  const e: string[] = [];
  const need = (k: string, ok: boolean, what: string) => { if (!ok) e.push(`source.${k}: ${what}`); };
  switch (s.type) {
    case 'preset': need('manifestId', isStr(s.manifestId), 'required'); break;
    case 'hf':
      need('url', isStr(s.url) && /^https:\/\/huggingface\.co\/.+\.gguf$/i.test(s.url as string), 'must be a https://huggingface.co/… .gguf link');
      need('sha256', typeof s.sha256 === 'string' && SHA.test(s.sha256), 'must be 64 lowercase hex characters');
      need('size', isInt(s.size, 1, Number.MAX_SAFE_INTEGER), 'must be a positive integer'); break;
    case 'file':
      need('name', isStr(s.name), 'required');
      need('sha256', typeof s.sha256 === 'string' && SHA.test(s.sha256), 'must be 64 lowercase hex characters');
      need('size', isInt(s.size, 1, Number.MAX_SAFE_INTEGER), 'must be a positive integer'); break;
    case 'endpoint':
      need('url', isStr(s.url), 'required');
      need('model', isStr(s.model), 'required'); break;
    default: e.push(`source.type: unknown type ${JSON.stringify(s.type)}`);
  }
  return e;
}

export function validateProfile(raw: unknown): ProfileResult {
  if (!isObj(raw)) return { ok: false, errors: ['profile must be an object'] };
  const p = raw;
  const errors: string[] = [];
  for (const k of REQUIRED) if (p[k] === undefined) errors.push(`${k}: missing`);
  for (const k of Object.keys(p)) if (!KEYS.includes(k)) errors.push(`${k}: unknown key`);
  if (p.id !== undefined && !(typeof p.id === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(p.id))) errors.push('id: lowercase letters, digits, ".", "_" or "-" (at most 64)');
  if (p.name !== undefined && !isStr(p.name)) errors.push('name: must be a non-empty string');
  const rt = typeof p.runtime === 'string' ? RUNTIMES[p.runtime] : undefined;
  if (p.runtime !== undefined && !rt) errors.push(`runtime: unknown runtime ${JSON.stringify(p.runtime)} (known: ${Object.keys(RUNTIMES).join(', ')})`);
  if (p.source !== undefined) {
    errors.push(...sourceErrors(p.source));
    const st = isObj(p.source) ? p.source.type : undefined;
    if (rt && typeof st === 'string' && !rt.sources.includes(st)) errors.push(`source.type: a ${st} source cannot run on the ${p.runtime} runtime`);
  }
  if (p.chatTemplate !== undefined && typeof p.chatTemplate !== 'string') errors.push('chatTemplate: must be a string');
  if (p.contextLength !== undefined && !isInt(p.contextLength, 128, 131072)) errors.push('contextLength: an integer from 128 to 131072');
  if (p.sampling !== undefined) {
    const s = p.sampling;
    if (!isObj(s)) errors.push('sampling: must be an object');
    else {
      for (const k of Object.keys(s)) if (!['temperature', 'top_p', 'seed', 'max_tokens', 'retry_temperature'].includes(k)) errors.push(`sampling.${k}: unknown key`);
      if (!isNum(s.temperature, 0, 2)) errors.push('sampling.temperature: a number from 0 to 2');
      if (!(typeof s.top_p === 'number' && s.top_p > 0 && s.top_p <= 1)) errors.push('sampling.top_p: a number above 0, at most 1');
      if (!isInt(s.seed, 0, 2 ** 31 - 1)) errors.push('sampling.seed: a non-negative integer');
      if (!isInt(s.max_tokens, 1, 1024)) errors.push('sampling.max_tokens: an integer from 1 to 1024');
      if (s.retry_temperature !== undefined && !isNum(s.retry_temperature, 0, 2)) errors.push('sampling.retry_temperature: a number from 0 to 2');
    }
  }
  if (p.promptProfile !== undefined && !isStr(p.promptProfile)) errors.push('promptProfile: must be a non-empty string');
  if (p.protocol !== undefined && p.protocol !== 'chat' && p.protocol !== 'chess-tokens') errors.push('protocol: "chat" or "chess-tokens"');
  if (p.promptHistory !== undefined && p.promptHistory !== 'full' && p.promptHistory !== 'none') errors.push('promptHistory: "full" or "none"');
  if (p.chatTemplateKwargs !== undefined && !isObj(p.chatTemplateKwargs)) errors.push('chatTemplateKwargs: must be an object');
  let unsupportedModes: MoveMode[] = [];
  if (p.moveModes !== undefined) {
    const mm = p.moveModes;
    if (!Array.isArray(mm) || !mm.length || mm.some((m) => !MODES.includes(m)) || new Set(mm).size !== mm.length) errors.push(`moveModes: a non-empty list of distinct ${MODES.join(' / ')}`);
    else {
      if (p.defaultMoveMode !== undefined && !mm.includes(p.defaultMoveMode)) errors.push(`defaultMoveMode: ${JSON.stringify(p.defaultMoveMode)} is not one of this profile's moveModes`);
      if (rt && !rt.grammar) unsupportedModes = (mm as MoveMode[]).filter((m) => m === 'constrained');
    }
  }
  if (p.defaultMoveMode !== undefined && unsupportedModes.includes(p.defaultMoveMode as MoveMode)) errors.push(`defaultMoveMode: "${p.defaultMoveMode}" is unsupported on the ${p.runtime} runtime (it has no grammar support)`);
  if (p.protocol === 'chess-tokens' && p.runtime !== 'wllama') errors.push('protocol: chess-tokens needs the wllama runtime');
  return errors.length ? { ok: false, errors } : { ok: true, profile: p as unknown as ModelProfile, unsupportedModes };
}

export function validateModelsFile(raw: unknown): { ok: boolean; errors: string[]; profiles: ModelProfile[] } {
  if (!isObj(raw) || !Array.isArray(raw.profiles)) return { ok: false, errors: ['models file: must have a "profiles" list'], profiles: [] };
  const errors: string[] = [];
  const profiles: ModelProfile[] = [];
  for (const k of Object.keys(raw)) if (!['schema_version', 'note', 'profiles', 'defaultOpponent', 'defaultCoach'].includes(k)) errors.push(`${k}: unknown key`);
  const seen = new Set<string>();
  raw.profiles.forEach((p: unknown, i: number) => {
    const r = validateProfile(p);
    const id = isObj(p) && typeof p.id === 'string' ? p.id : `#${i}`;
    if (!r.ok) errors.push(...r.errors.map((e) => `${id}: ${e}`));
    else {
      if (seen.has(r.profile.id)) errors.push(`${id}: duplicate id`);
      seen.add(r.profile.id);
      profiles.push(r.profile);
    }
  });
  const d = raw.defaultOpponent;
  if (d !== undefined) {
    const okLadder = typeof d === 'string' && /^ladder:L[0-3]$/.test(d);
    const okPreset = typeof d === 'string' && d.startsWith('preset:') && seen.has(d.slice(7));
    if (!okLadder && !okPreset) errors.push(`defaultOpponent: ${JSON.stringify(d)} names no profile or ladder level`);
  }
  const c = raw.defaultCoach;
  if (c !== undefined) {
    const okRules = c === 'rules';
    const okPreset = typeof c === 'string' && c.startsWith('preset:') && seen.has(c.slice(7));
    if (!okRules && !okPreset) errors.push(`defaultCoach: ${JSON.stringify(c)} must be "rules" or a profile`);
  }
  return { ok: errors.length === 0, errors, profiles };
}
