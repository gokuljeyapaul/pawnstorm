import type { MoveMode } from '../game/types';

export const PROMPT_PROFILE_VERSION = 'v1';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }

export interface PromptInput {
  fen: string;
  history: string[];
  mode: MoveMode;
  legalSan: string[];
  lastError?: string | null;
  historyLimit?: number;
}

export function asciiBoard(_fen: string): string { return ''; }
export function buildMessages(_p: PromptInput): ChatMessage[] { return []; }

/**
 * Shorten history (never the FEN or the legal-move list) until the prompt fits
 * contextLength - answerBudget according to `countTokens`.
 */
export async function fitPrompt(
  _p: PromptInput,
  _contextLength: number,
  _answerBudget: number,
  _countTokens: (messages: ChatMessage[]) => Promise<number>,
): Promise<{ messages: ChatMessage[]; tokens: number; historyKept: number; fits: boolean }> {
  return { messages: [], tokens: 0, historyKept: 0, fits: false };
}
