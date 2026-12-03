import { Board, START_FEN } from './rules';
import type { GameRecord, GameMetadata } from './types';

export interface ParsedPgn { headers: Record<string, string>; sans: string[]; startFen: string; result: string; }

const pascal = (k: string) => k.split(/[_\s-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const clean = (v: string) => v.replace(/[{}\n\r]/g, ' ').trim();

function metaHeaders(prefix: string, meta: GameMetadata): [string, string][] {
  return Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => [prefix + pascal(k), String(v)]);
}

/** PGN with the D10 metadata as headers (WhiteSha256, BlackModelId, PawnstormAppVersion, ...). */
export function toPgn(r: GameRecord): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const headers: [string, string][] = [
    ['Event', String(r.metadata.run.event ?? 'pawnstorm game')],
    ['Site', 'pawnstorm'],
    ['Date', String(r.metadata.run.date ?? date)],
    ['Round', String(r.metadata.run.round ?? '-')],
    ['White', r.white],
    ['Black', r.black],
    ['Result', r.result],
    ['Termination', r.termination],
  ];
  if (r.startFen !== START_FEN) headers.push(['SetUp', '1'], ['FEN', r.startFen]);
  if (r.opening) headers.push(['Opening', r.opening]);
  headers.push(...metaHeaders('White', r.metadata.white), ...metaHeaders('Black', r.metadata.black), ...metaHeaders('Pawnstorm', r.metadata.run));
  const seen = new Set<string>();
  const head = headers.filter(([k]) => (seen.has(k) ? false : (seen.add(k), true))).map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n');

  const parts = r.startFen.split(' ');
  let moveNo = Number(parts[5] ?? 1);
  let white = (parts[1] ?? 'w') === 'w';
  const toks: string[] = [];
  r.moves.forEach((m, i) => {
    if (white) toks.push(`${moveNo}.`);
    else if (i === 0) toks.push(`${moveNo}...`);
    toks.push(m.san);
    const notes: string[] = [];
    if (m.flagged) notes.push('pawnstorm moved for the model');
    if (m.reason) notes.push(clean(m.reason).slice(0, 200));
    if (notes.length) toks.push(`{${notes.join(' | ')}}`);
    if (!white) moveNo++;
    white = !white;
  });
  toks.push(r.result);
  const lines: string[] = [];
  let line = '';
  for (const t of toks) {
    if ((line + ' ' + t).length > 79 && line) { lines.push(line); line = t; } else line = line ? `${line} ${t}` : t;
  }
  if (line) lines.push(line);
  return `${head}\n\n${lines.join('\n')}\n`;
}

export function fromPgn(pgn: string): ParsedPgn {
  const headers: Record<string, string> = {};
  const headerRe = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = headerRe.exec(pgn))) headers[m[1]] = m[2].replace(/\\(["\\])/g, '$1');
  let body = pgn.replace(headerRe, '');
  body = body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  while (/\([^()]*\)/.test(body)) body = body.replace(/\([^()]*\)/g, ' ');
  body = body.replace(/\$\d+/g, ' ');
  const startFen = headers.SetUp === '1' && headers.FEN ? headers.FEN : START_FEN;
  const board = new Board(startFen);
  const sans: string[] = [];
  let result = headers.Result ?? '*';
  for (const raw of body.split(/\s+/)) {
    const tok = raw.replace(/^\d+\.(\.\.)?/, '');
    if (!tok) continue;
    if (['1-0', '0-1', '1/2-1/2', '*'].includes(tok)) { result = tok; continue; }
    const san = tok.replace(/[!?]+$/, '');
    const bare = san.replace(/[+#]$/, '');
    const match = board.legal().find((x) => x.san === san || x.san.replace(/[+#]$/, '') === bare || x.uci === bare);
    const played = match ? board.play(match.san) : null;
    if (!played) throw new Error(`PGN: illegal or unreadable move "${tok}" after ${sans.length} plies`);
    sans.push(played.san);
  }
  return { headers, sans, startFen, result };
}
