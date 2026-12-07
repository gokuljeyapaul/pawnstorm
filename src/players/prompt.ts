import type { MoveMode } from '../game/types';

/** Bump when the prompt text changes: it is recorded with every result (D10). */
export const PROMPT_PROFILE_VERSION = 'v2';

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

// Profile v2 (measured in docs/evidence/S0b/prompt_variants.md): the choice comes last. Putting
// the legal-move list at the end with "answer with exactly one of these" raised first-try
// legality for Qwen3-0.6B from 92.5% to 97.5% on 40 fixed positions; grouping moves by piece
// lowered it to 60%, and explaining SAN marks (+, #, x) did not change mate-in-1 success.
export function buildMessages(p: PromptInput): ChatMessage[] {
  const side = p.fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const listed = p.mode !== 'free';
  const system =
    `You are a chess player playing ${side}. ` +
    (listed
      ? `You will be given the position and the list of your legal moves. Choose the best move from that list and copy it exactly.\n`
      : `Reply with exactly one legal move in SAN (for example e4, Nf3, O-O, exd5, e8=Q).\n`) +
    `Answer in this format and nothing else:\nMove: <${listed ? 'one move from the list' : 'your move'}>\nReason: <one short sentence>`;
  const blocks = [
    `Board (White uppercase, Black lowercase):\n${asciiBoard(p.fen)}`,
    `FEN: ${p.fen}`,
    `Moves so far: ${historyText(p.history, p.historyLimit)}`,
    listed
      ? `You play ${side}. Your legal moves (answer with exactly one of these):\n${p.legalSan.join(', ')}`
      : `You play ${side}. Answer with exactly one legal move.`,
  ];
  if (p.lastError) blocks.push(`${p.lastError} Choose a different move${listed ? ' from the list above' : ''}.`);
  return [
    { role: 'system', content: system },
    { role: 'user', content: blocks.join('\n\n') },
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
  const cap = Math.min(p.history.length, p.historyLimit ?? p.history.length);
  const full = await at(cap);
  if (full.tokens <= budget) return { ...full, fits: true };
  const none = await at(0);
  if (none.tokens > budget) return { ...none, fits: false };
  // binary search the largest number of recent plies that fits
  let lo = 0, hi = cap - 1, best = none;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi + 1) / 2);
    const r = await at(mid);
    if (r.tokens <= budget) { best = r; lo = mid; } else hi = mid - 1;
  }
  return { ...best, fits: true };
}
