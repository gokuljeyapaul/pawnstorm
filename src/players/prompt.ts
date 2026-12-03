import type { MoveMode } from '../game/types';

/** Bump when the prompt text changes: it is recorded with every result (D10). */
export const PROMPT_PROFILE_VERSION = 'v1';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }

export interface PromptInput {
  fen: string;
  history: string[];
  mode: MoveMode;
  legalSan: string[];
  lastError?: string | null;
  /** keep only the last N plies of history (undefined = all) */
  historyLimit?: number;
}

export function asciiBoard(fen: string): string {
  const rows = fen.split(' ')[0].split('/');
  const lines = ['  +-----------------+'];
  rows.forEach((row, i) => {
    const cells: string[] = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let k = 0; k < Number(ch); k++) cells.push('.');
      else cells.push(ch);
    }
    lines.push(`${8 - i} | ${cells.join(' ')} |`);
  });
  lines.push('  +-----------------+', '    a b c d e f g h');
  return lines.join('\n');
}

function historyText(history: string[], limit?: number): string {
  if (!history.length) return '(none, this is the first move)';
  const keep = limit === undefined ? history.length : Math.max(0, Math.min(limit, history.length));
  if (keep === 0) return '(earlier moves omitted; the FEN above is the full position)';
  const start = history.length - keep;
  const parts: string[] = [];
  for (let i = start; i < history.length; i++) {
    if (i % 2 === 0) parts.push(`${i / 2 + 1}. ${history[i]}`);
    else parts.push(i === start ? `${(i + 1) / 2}... ${history[i]}` : history[i]);
  }
  return (start > 0 ? '... ' : '') + parts.join(' ');
}

export function buildMessages(p: PromptInput): ChatMessage[] {
  const side = p.fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const system =
    `You are a chess player. You play ${side}. Reply with exactly one legal move in SAN ` +
    `(for example e4, Nf3, O-O, exd5, e8=Q), then one short reason.\n` +
    `Answer in this format and nothing else:\nMove: <your move>\nReason: <one short sentence>`;
  const lines = [
    `Position (FEN): ${p.fen}`,
    `Board (White pieces are uppercase, Black lowercase):\n${asciiBoard(p.fen)}`,
    `You play: ${side}`,
    `Moves so far: ${historyText(p.history, p.historyLimit)}`,
  ];
  if (p.mode !== 'free') lines.push(`Legal moves: ${p.legalSan.join(', ')}`);
  if (p.lastError) lines.push(`Your previous answer was rejected: ${p.lastError}`);
  lines.push(`Your move as ${side}:`);
  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n') },
  ];
}

/**
 * Shorten history (never the FEN or the legal-move list) until the prompt fits
 * contextLength - answerBudget according to `countTokens` (the model's own tokenizer in the app).
 */
export async function fitPrompt(
  p: PromptInput,
  contextLength: number,
  answerBudget: number,
  countTokens: (messages: ChatMessage[]) => Promise<number>,
): Promise<{ messages: ChatMessage[]; tokens: number; historyKept: number; fits: boolean }> {
  const budget = contextLength - answerBudget;
  const at = async (keep: number) => {
    const messages = buildMessages({ ...p, historyLimit: keep });
    return { messages, tokens: await countTokens(messages), historyKept: keep };
  };
  const full = await at(p.history.length);
  if (full.tokens <= budget) return { ...full, fits: true };
  const none = await at(0);
  if (none.tokens > budget) return { ...none, fits: false };
  // binary search the largest number of recent plies that fits
  let lo = 0, hi = p.history.length - 1, best = none;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi + 1) / 2);
    const r = await at(mid);
    if (r.tokens <= budget) { best = r; lo = mid; } else hi = mid - 1;
  }
  return { ...best, fits: true };
}
