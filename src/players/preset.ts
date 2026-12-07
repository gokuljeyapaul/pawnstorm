// Bundled presets: the pinned file (scripts/model_manifest.json) plus its profile (config/models.json),
// and the one way to turn a loaded preset into a Player, shared by the app and the test arena.
import manifestJson from '../../scripts/model_manifest.json';
import profilesJson from '../../config/models.json';
import limitsJson from '../../config/limits.json';
import { loadLimits } from '../config/limits';
import { validateModelsFile } from '../models/profile';
import type { IllegalPolicy, MoveMode } from '../game/types';
import type { Sampling } from '../runtimes/types';
import type { WllamaRuntime } from '../runtimes/wllama';
import { makeModelPlayer } from './model-player';
import { makeTokenChessPlayer } from './chess-tokens';
import type { Player } from './types';

export interface PresetProfile {
  id: string; name: string; contextLength: number; protocol?: 'chat' | 'chess-tokens';
  sampling: Sampling; chatTemplateKwargs?: Record<string, unknown>; moveModes?: MoveMode[]; promptHistory?: 'full' | 'none';
}
export interface PresetFile { id: string; name: string; repo: string; revision: string; file: string; sha256: string; size: number; quant: string; params_b?: number; license?: string; }
export interface Preset { profile: PresetProfile; file: PresetFile; }

// config/models.json is validated when the app starts (A15): a bad profile stops the app with the
// reasons instead of being repaired or skipped silently
const profileCheck = validateModelsFile(profilesJson);
if (!profileCheck.ok) throw new Error(`config/models.json refused: ${profileCheck.errors.join('; ')}`);
const profiles = (profilesJson as unknown as { profiles: PresetProfile[] }).profiles;
const files = (manifestJson as unknown as { models: PresetFile[] }).models;
export const limits = loadLimits(limitsJson);
/** The default opponent, chosen by measurement (S0b `model_selection.md`); `preset:<id>`. */
export const DEFAULT_OPPONENT: string = (profilesJson as unknown as { defaultOpponent?: string }).defaultOpponent ?? `preset:${files[0].id}`;

/** The coach in guided mode: "rules" (deterministic hints) or a preset, chosen by measurement (A18). */
export const DEFAULT_COACH: string = (profilesJson as unknown as { defaultCoach?: string }).defaultCoach ?? 'rules';

/** a chess-trained model (reads the board as chess tokens) rather than a general chat model; chat models are labelled experimental */
export function isChessTrained(id: string): boolean { return profiles.find((p) => p.id === id)?.protocol === 'chess-tokens'; }

export function presetIds(): string[] { return profiles.filter((p) => files.some((f) => f.id === p.id)).map((p) => p.id); }
export function getPreset(id: string): Preset | null {
  const profile = profiles.find((p) => p.id === id);
  const file = files.find((f) => f.id === id);
  return profile && file ? { profile, file } : null;
}
/** Where a preset downloads from: its pinned revision on Hugging Face (never from the app's own host, D16). */
export const presetUrl = (f: PresetFile) => `https://huggingface.co/${f.repo}/resolve/${f.revision}/${f.file}`;

export interface SeatOptions { policy: IllegalPolicy; mode?: MoveMode; appVersion: string; device: string; seed: number; temperature?: number; }

export function makePresetPlayer(p: Preset, runtime: WllamaRuntime, o: SeatOptions): Player {
  const model = { id: p.file.id, name: p.file.name, file: p.file.file, sha256: p.file.sha256, quant: p.file.quant, verified: true };
  if (p.profile.protocol === 'chess-tokens') {
    return makeTokenChessPlayer({ model, runtime, policy: o.policy, appVersion: o.appVersion, device: o.device, seed: o.seed });
  }
  return makeModelPlayer({
    model, runtime, sampling: { ...p.profile.sampling, ...(o.temperature !== undefined ? { temperature: o.temperature } : {}) },
    contextLength: p.profile.contextLength, mode: o.mode ?? 'listed', policy: o.policy, maxRetries: limits.maxRetries,
    answerTimeoutMs: limits.answerTimeoutMs, appVersion: o.appVersion, device: o.device, seed: o.seed, promptHistory: p.profile.promptHistory,
  });
}

export function deviceString(): string {
  const ua = navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/)?.[0] ?? 'browser';
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return `${navigator.hardwareConcurrency} cores${mem ? `, ${mem} GB` : ''}; ${navigator.platform}; ${ua}; isolated=${crossOriginIsolated}`;
}
