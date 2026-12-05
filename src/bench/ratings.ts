// Ladder ratings (D9): a Bradley–Terry model fitted by maximum likelihood, reported on the
// familiar 400-point logistic scale, anchored at L0 = 0, with 95% confidence intervals from the
// observed Fisher information. Draws count as half a win for each side. These are ratings
// relative to this app's ladder only: never FIDE or online-site ratings.

export interface GameResult { white: string; black: string; score: number; /* 1, 0.5, 0 for white */ }

export interface Rating {
  player: string;
  games: number;
  opponents: number;
  score: number;
  /** null when the fit is unbounded (all wins or all losses) */
  rating: number | null;
  ci95: [number, number] | null;
  /** D9: shown only with >= minGames games against >= minOpponents opponents */
  shown: boolean;
  note?: string;
  /** why a player has no number, for the UI: unbeaten, scoreless, or not linked to the anchor */
  why?: 'won' | 'lost' | 'unlinked';
}

export interface FitOptions { anchor?: string; minGames?: number; minOpponents?: number; maxIter?: number; }

const SCALE = 400 / Math.LN10;

function invert(m: number[][]): number[][] | null {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f) for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((r) => r.slice(n));
}

export function fitRatings(games: GameResult[], o: FitOptions = {}): Rating[] {
  const anchor = o.anchor ?? 'ladder:L0';
  const minGames = o.minGames ?? 40;
  const minOpp = o.minOpponents ?? 2;
  const players = [...new Set(games.flatMap((g) => [g.white, g.black]))].sort();
  const idx = new Map(players.map((p, i) => [p, i]));
  const n = players.length;
  const N = Array.from({ length: n }, () => new Array<number>(n).fill(0)); // games between i and j
  const W = new Array<number>(n).fill(0); // total score
  const opp = players.map(() => new Set<string>());
  for (const g of games) {
    const i = idx.get(g.white)!, j = idx.get(g.black)!;
    N[i][j]++; N[j][i]++;
    W[i] += g.score; W[j] += 1 - g.score;
    opp[i].add(g.black); opp[j].add(g.white);
  }
  const played = players.map((_, i) => N[i].reduce((s, x) => s + x, 0));
  // A finite fit exists only among players linked both ways by points (arrow i -> j when i took
  // points from j): one strongly connected group. Fit the group holding the anchor (when it has
  // two or more players; else the largest group, ties to the first player by name). Everyone
  // else is unbounded relative to it: above when they won every game against it, below when they
  // lost every game, not comparable when no games link them. Their games are left out of the fit.
  const reach = players.map((_, i) => new Set([i]));
  for (const g of games) {
    const i = idx.get(g.white)!, j = idx.get(g.black)!;
    if (g.score > 0) reach[i].add(j);
    if (g.score < 1) reach[j].add(i);
  }
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < n; i++) for (const k of [...reach[i]]) for (const m of reach[k]) if (!reach[i].has(m)) { reach[i].add(m); changed = true; }
  }
  const group = players.map((_, i) => players.map((_, j) => j).filter((j) => reach[i].has(j) && reach[j].has(i)));
  const multi = group.filter((g) => g.length > 1).sort((x, y) => y.length - x.length || x[0] - y[0]);
  const ai = idx.get(anchor);
  const home = new Set(ai !== undefined && group[ai].length > 1 ? group[ai] : (multi[0] ?? []));
  const bounded = players.map((_, i) => home.has(i));
  const Wb = new Array<number>(n).fill(0); // score in games inside the fitted group
  for (const g of games) {
    const i = idx.get(g.white)!, j = idx.get(g.black)!;
    if (bounded[i] && bounded[j]) { Wb[i] += g.score; Wb[j] += 1 - g.score; }
  }
  const pi = new Array<number>(n).fill(1);
  for (let it = 0; it < (o.maxIter ?? 10_000); it++) {
    let delta = 0;
    for (let i = 0; i < n; i++) {
      if (!bounded[i]) continue;
      let den = 0;
      for (let j = 0; j < n; j++) if (N[i][j] && bounded[j]) den += N[i][j] / (pi[i] + pi[j]);
      const next = den > 0 ? Wb[i] / den : pi[i];
      delta = Math.max(delta, Math.abs(Math.log(next / pi[i])));
      pi[i] = next;
    }
    if (delta < 1e-10) break;
  }
  // the anchor is fixed at 0; when it is not in the fitted group, the group's first player by name is
  let a: number | undefined = ai !== undefined && bounded[ai] ? ai : bounded.indexOf(true);
  if (a === -1) a = undefined;
  const ref = a !== undefined ? pi[a] : 1;
  const theta = pi.map((p) => Math.log(p / ref));
  // observed Fisher information over bounded players, anchor removed
  const free = players.map((_, i) => i).filter((i) => bounded[i] && i !== a);
  const info = free.map((i) => free.map((j) => {
    if (i === j) {
      let s = 0;
      for (let k = 0; k < n; k++) if (N[i][k] && bounded[k]) { const p = 1 / (1 + Math.exp(theta[k] - theta[i])); s += N[i][k] * p * (1 - p); }
      return s;
    }
    if (!N[i][j]) return 0;
    const p = 1 / (1 + Math.exp(theta[j] - theta[i]));
    return -N[i][j] * p * (1 - p);
  }));
  const cov = free.length ? invert(info) : [];
  const unboundedNote = (i: number): string => {
    if (!home.size) return W[i] === played[i] ? 'won every game: unbounded' : W[i] === 0 ? 'lost every game: below the ladder, unbounded' : 'no games link it to the anchor: not comparable';
    const above = [...home].some((h) => reach[i].has(h)), below = [...home].some((h) => reach[h].has(i));
    const alone = group[i].length === 1;
    if (above && !below) return alone && W[i] === played[i] ? 'won every game: unbounded' : `won every game against ${players[a!]}'s group: unbounded above it`;
    if (below && !above) return alone && W[i] === 0 ? 'lost every game: below the ladder, unbounded' : `lost every game against ${players[a!]}'s group: below it, unbounded`;
    return `no games link it to ${players[a!]}'s group: not comparable`;
  };
  return players.map((p, i) => {
    const shown = played[i] >= minGames && opp[i].size >= minOpp;
    const base = { player: p, games: played[i], opponents: opp[i].size, score: played[i] ? W[i] / played[i] : 0, shown };
    if (!bounded[i]) { const note = unboundedNote(i); return { ...base, rating: null, ci95: null, note, why: note.startsWith('won') ? 'won' as const : note.startsWith('lost') ? 'lost' as const : 'unlinked' as const }; }
    const r = theta[i] * SCALE;
    if (i === a) return { ...base, rating: 0, ci95: [0, 0] as [number, number], note: 'anchor' };
    const k = free.indexOf(i);
    const v = cov && k >= 0 ? cov[k][k] : NaN;
    const half = Number.isFinite(v) && v > 0 ? 1.96 * Math.sqrt(v) * SCALE : NaN;
    return { ...base, rating: r, ci95: Number.isFinite(half) ? [r - half, r + half] as [number, number] : null };
  });
}

export function scoreOf(result: string): number | null {
  return result === '1-0' ? 1 : result === '0-1' ? 0 : result === '1/2-1/2' ? 0.5 : null;
}
