// Model profiles (D4): schema validation for config/models.json and user-added models. (skeleton)
import type { MoveMode } from '../game/types';
export interface ModelProfile { id: string; name: string; source: Record<string, unknown>; runtime: string; chatTemplate: string; contextLength: number; sampling: Record<string, number>; promptProfile: string; moveModes: MoveMode[]; defaultMoveMode: MoveMode; [k: string]: unknown }
export type ProfileResult = { ok: true; profile: ModelProfile; unsupportedModes: MoveMode[] } | { ok: false; errors: string[] };
export function validateProfile(_raw: unknown): ProfileResult { return { ok: false, errors: ['not implemented'] }; }
export function validateModelsFile(_raw: unknown): { ok: boolean; errors: string[]; profiles: ModelProfile[] } { return { ok: false, errors: ['not implemented'], profiles: [] }; }
