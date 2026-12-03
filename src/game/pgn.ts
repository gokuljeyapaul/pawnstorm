import type { GameRecord } from './types';

export interface ParsedPgn { headers: Record<string, string>; sans: string[]; startFen: string; result: string; }

export function toPgn(_record: GameRecord): string { return ''; }
export function fromPgn(_pgn: string): ParsedPgn { return { headers: {}, sans: [], startFen: '', result: '*' }; }
