import type { GameRecord } from '../src/game/types';

/** Illegal/unparseable reply counts for one side of a game (every attempt is in the record). */
export function illegalStats(r: GameRecord, side: 'white' | 'black') {
  const moves = r.moves.filter((m) => m.by === side);
  const forfeitAttempts = r.forfeit && (r.forfeit.by === 'w') === (side === 'white') ? r.forfeit.attempts : [];
  const all = [...moves.flatMap((m) => m.attempts ?? []), ...forfeitAttempts];
  const turns = moves.filter((m) => m.attempts).length + (forfeitAttempts.length ? 1 : 0);
  const firstAttemptFailures = moves.filter((m) => m.attempts && !m.attempts[0].parse.ok).length + (forfeitAttempts.length ? 1 : 0);
  return { turns, attempts: all.length, illegal: all.filter((a) => !a.parse.ok).length, firstAttemptFailures, flagged: moves.filter((m) => m.flagged).length, forfeit: forfeitAttempts.length > 0 };
}
