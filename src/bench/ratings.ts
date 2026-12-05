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
  // players with every point or no point have an unbounded MLE: fit the rest, report them as unbounded
  const bounded = players.map((_, i) => played[i] > 0 && W[i] > 0 && W[i] < played[i]);
  const pi = new Array<number>(n).fill(1);
  for (let it = 0; it < (o.maxIter ?? 10_000); it++) {
    let delta = 0;
    for (let i = 0; i < n; i++) {
      if (!bounded[i]) continue;
      let den = 0;
      for (let j = 0; j < n; j++) if (N[i][j] && bounded[j]) den += N[i][j] / (pi[i] + pi[j]);
      // games against unbounded players: approximate their strength as extreme
      for (let j = 0; j < n; j++) if (N[i][j] && !bounded[j]) den += N[i][j] / (pi[i] + (W[j] > 0 ? 1e6 : 1e-6) * pi[i]);
      const next = den > 0 ? W[i] / den : pi[i];
      delta = Math.max(delta, Math.abs(Math.log(next / pi[i])));
      pi[i] = next;
    }
    if (delta < 1e-10) break;
  }
  // the anchor is fixed at 0; when it does not play (or has every point or none), the first player
  // by name with a finite rating is the anchor instead, so ratings are always relative to someone
  let a = idx.get(anchor);
  if (a === undefined || !bounded[a]) { const f = bounded.indexOf(true); a = f >= 0 ? f : undefined; }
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
  return players.map((p, i) => {
    const shown = played[i] >= minGames && opp[i].size >= minOpp;
    const base = { player: p, games: played[i], opponents: opp[i].size, score: played[i] ? W[i] / played[i] : 0, shown };
    if (!bounded[i]) return { ...base, rating: null, ci95: null, note: W[i] === 0 ? 'lost every game: below the ladder, unbounded' : 'won every game: unbounded' };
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
