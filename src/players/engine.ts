// Compact 0x88 move generator used only inside the ladder bots' search (speed). The rules
// authority for the app is chess.js (src/game/rules.ts); this generator is checked against
// the same perft fixtures (tests/unit/ladder.test.ts) and every bot move is re-validated.

export const EMPTY = 0, P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const VAL = [0, 1, 3, 3, 5, 9, 0];
const N_OFF = [-33, -31, -18, -14, 14, 18, 31, 33];
const B_OFF = [-17, -15, 15, 17];
const R_OFF = [-16, -1, 1, 16];
const K_OFF = [-17, -16, -15, -1, 1, 15, 16, 17];
// castling bits
const WK = 1, WQ = 2, BK = 4, BQ = 8;

const sqOf = (name: string) => (name.charCodeAt(0) - 97) + (name.charCodeAt(1) - 49) * 16;
const nameOf = (sq: number) => String.fromCharCode(97 + (sq & 7)) + String.fromCharCode(49 + (sq >> 4));

// move packing: from(7) | to(7)<<7 | promo(3)<<14 | flag(3)<<17
const F_NONE = 0, F_EP = 1, F_CASTLE = 2, F_DOUBLE = 3;
const mk = (f: number, t: number, promo = 0, flag = F_NONE) => f | (t << 7) | (promo << 14) | (flag << 17);
export const mFrom = (m: number) => m & 127;
export const mTo = (m: number) => (m >> 7) & 127;
export const mPromo = (m: number) => (m >> 14) & 7;
const mFlag = (m: number) => (m >> 17) & 7;

interface Undo { m: number; captured: number; castling: number; ep: number; half: number; }

export class FastBoard {
  b = new Int8Array(128);
  turn = 1; // 1 white, -1 black
  castling = 0;
  ep = -1;
  half = 0;
  private stack: Undo[] = [];

  constructor(fen: string) {
    const [place, side, cast, ep, half] = fen.split(' ');
    let r = 7, f = 0;
    for (const ch of place) {
      if (ch === '/') { r--; f = 0; continue; }
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1;
      this.b[r * 16 + f] = ch === ch.toLowerCase() ? -t : t;
      f++;
    }
    this.turn = side === 'b' ? -1 : 1;
    this.castling = (cast.includes('K') ? WK : 0) | (cast.includes('Q') ? WQ : 0) | (cast.includes('k') ? BK : 0) | (cast.includes('q') ? BQ : 0);
    this.ep = ep && ep !== '-' ? sqOf(ep) : -1;
    this.half = Number(half ?? 0);
  }

  attacked(sq: number, by: number): boolean {
    const b = this.b;
    // pawns
    const pdir = by === 1 ? -16 : 16;
    for (const d of [pdir - 1, pdir + 1]) {
      const s = sq + d;
      if (!(s & 0x88) && b[s] === P * by) return true;
    }
    for (const d of N_OFF) { const s = sq + d; if (!(s & 0x88) && b[s] === N * by) return true; }
    for (const d of K_OFF) { const s = sq + d; if (!(s & 0x88) && b[s] === K * by) return true; }
    for (const d of B_OFF) {
      for (let s = sq + d; !(s & 0x88); s += d) { const p = b[s]; if (p) { if (p === B * by || p === Q * by) return true; break; } }
    }
    for (const d of R_OFF) {
      for (let s = sq + d; !(s & 0x88); s += d) { const p = b[s]; if (p) { if (p === R * by || p === Q * by) return true; break; } }
    }
    return false;
  }

  kingSq(color: number): number {
    for (let s = 0; s < 128; s++) if (!(s & 0x88) && this.b[s] === K * color) return s;
    return -1;
  }

  inCheck(): boolean { return this.attacked(this.kingSq(this.turn), -this.turn); }

  pseudo(): number[] {
    const out: number[] = [];
    const b = this.b, us = this.turn;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === P) {
        const fwd = 16 * us, startRank = us === 1 ? 1 : 6, lastRank = us === 1 ? 7 : 0;
        const t = s + fwd;
        if (!(t & 0x88) && !b[t]) {
          if (t >> 4 === lastRank) for (const pr of [Q, R, B, N]) out.push(mk(s, t, pr));
          else {
            out.push(mk(s, t));
            const t2 = t + fwd;
            if (s >> 4 === startRank && !b[t2]) out.push(mk(s, t2, 0, F_DOUBLE));
          }
        }
        for (const d of [fwd - 1, fwd + 1]) {
          const c = s + d;
          if (c & 0x88) continue;
          if (b[c] * us < 0) {
            if (c >> 4 === lastRank) for (const pr of [Q, R, B, N]) out.push(mk(s, c, pr));
            else out.push(mk(s, c));
          } else if (c === this.ep) out.push(mk(s, c, 0, F_EP));
        }
      } else if (p === N || p === K) {
        for (const d of p === N ? N_OFF : K_OFF) {
          const t = s + d;
          if (!(t & 0x88) && b[t] * us <= 0) out.push(mk(s, t));
        }
        if (p === K) this.castles(s, out);
      } else {
        const dirs = p === B ? B_OFF : p === R ? R_OFF : K_OFF;
        for (const d of dirs) {
          for (let t = s + d; !(t & 0x88); t += d) {
            if (b[t] * us > 0) break;
            out.push(mk(s, t));
            if (b[t]) break;
          }
        }
      }
    }
    return out;
  }

  private castles(s: number, out: number[]) {
    const us = this.turn, b = this.b, them = -us;
    const home = us === 1 ? 4 : 116;
    if (s !== home) return;
    const kBit = us === 1 ? WK : BK, qBit = us === 1 ? WQ : BQ;
    if (this.castling & kBit && !b[home + 1] && !b[home + 2] && b[home + 3] === R * us &&
        !this.attacked(home, them) && !this.attacked(home + 1, them) && !this.attacked(home + 2, them)) out.push(mk(home, home + 2, 0, F_CASTLE));
    if (this.castling & qBit && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === R * us &&
        !this.attacked(home, them) && !this.attacked(home - 1, them) && !this.attacked(home - 2, them)) out.push(mk(home, home - 2, 0, F_CASTLE));
  }

  make(m: number): void {
    const b = this.b, f = mFrom(m), t = mTo(m), flag = mFlag(m), promo = mPromo(m), us = this.turn;
    const moving = b[f];
    let captured = b[t];
    this.stack.push({ m, captured, castling: this.castling, ep: this.ep, half: this.half });
    b[t] = promo ? promo * us : moving;
    b[f] = EMPTY;
    if (flag === F_EP) { const cs = t - 16 * us; captured = b[cs]; b[cs] = EMPTY; this.stack[this.stack.length - 1].captured = captured; }
    if (flag === F_CASTLE) {
      if (t > f) { b[f + 1] = b[f + 3]; b[f + 3] = EMPTY; } else { b[f - 1] = b[f - 4]; b[f - 4] = EMPTY; }
    }
    this.ep = flag === F_DOUBLE ? f + 16 * us : -1;
    this.half = Math.abs(moving) === P || captured ? 0 : this.half + 1;
    // castling rights
    for (const sq of [f, t]) {
      if (sq === 4) this.castling &= ~(WK | WQ);
      if (sq === 116) this.castling &= ~(BK | BQ);
      if (sq === 0) this.castling &= ~WQ;
      if (sq === 7) this.castling &= ~WK;
      if (sq === 112) this.castling &= ~BQ;
      if (sq === 119) this.castling &= ~BK;
    }
    this.turn = -us;
  }

  unmake(): void {
    const u = this.stack.pop()!;
    const b = this.b, m = u.m, f = mFrom(m), t = mTo(m), flag = mFlag(m), promo = mPromo(m);
    this.turn = -this.turn;
    const us = this.turn;
    b[f] = promo ? P * us : b[t];
    b[t] = flag === F_EP ? EMPTY : u.captured;
    if (flag === F_EP) b[t - 16 * us] = u.captured;
    if (flag === F_CASTLE) {
      if (t > f) { b[f + 3] = b[f + 1]; b[f + 1] = EMPTY; } else { b[f - 4] = b[f - 1]; b[f - 1] = EMPTY; }
    }
    this.castling = u.castling; this.ep = u.ep; this.half = u.half;
  }

  legal(): number[] {
    const res: number[] = [];
    const us = this.turn;
    for (const m of this.pseudo()) {
      this.make(m);
      if (!this.attacked(this.kingSq(us), -us)) res.push(m);
      this.unmake();
    }
    return res;
  }

  perft(depth: number): number {
    if (depth === 0) return 1;
    let n = 0;
    for (const m of this.legal()) { this.make(m); n += this.perft(depth - 1); this.unmake(); }
    return n;
  }

  /** white minus black material in pawns */
  material(): number {
    let s = 0;
    for (let i = 0; i < 128; i++) { if (i & 0x88) { i += 7; continue; } const p = this.b[i]; if (p) s += p > 0 ? VAL[p] : -VAL[-p]; }
    return s;
  }

  /** captured value + promotion gain of a move (before it is made) */
  gain(m: number): number {
    const flag = mFlag(m);
    let g = flag === F_EP ? 1 : VAL[Math.abs(this.b[mTo(m)])];
    const pr = mPromo(m);
    if (pr) g += VAL[pr] - 1;
    return g;
  }

  /** chess.js's insufficient-material rule (K v K, K+minor v K, bishops all on one colour) */
  insufficient(): boolean {
    let minors = 0, bishops = 0, bishopColours = 0;
    for (let i = 0; i < 128; i++) {
      if (i & 0x88) { i += 7; continue; }
      const p = Math.abs(this.b[i]);
      if (!p || p === K) continue;
      if (p === P || p === R || p === Q) return false;
      minors++;
      if (p === B) { bishops++; bishopColours |= 1 << (((i & 7) + (i >> 4)) % 2); }
    }
    if (minors <= 1) return true;
    return bishops === minors && bishopColours !== 3;
  }

  uci(m: number): string { return nameOf(mFrom(m)) + nameOf(mTo(m)) + (mPromo(m) ? ' pnbrqk'[mPromo(m)] : ''); }
}
