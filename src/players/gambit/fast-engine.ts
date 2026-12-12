// Copied unchanged (except this line and the import path) from gambit@b1b713d, gambit/engine/ts/fast-engine.ts.
// gambit engine, E4 (docs/ENGINE.md): the same evaluation network and the same alpha-beta search as
// net-engine.ts, made fast. Own 0x88 board with
//   - incremental network inputs: each move records the squares it changes; the first layer
//     (the "accumulator", one per point of view) is updated from the parent position by adding and
//     subtracting only those rows, and only when a position is actually evaluated (NNUE-style);
//   - incremental Zobrist keys, tracked king squares and piece counts;
//   - no allocation per node: moves, scores and undo data live in preallocated typed arrays;
//   - the second layer skips inputs the clipped ReLU zeroed.
// With `search: 'e3'` the search is node-for-node the one in net-engine.ts (same move order, same
// transposition table, same budget accounting), so at the same node budget it plays the same moves,
// only sooner. No third-party chess code. MIT, like the rest of gambit.
import type { Player } from '../types';
import { NET_WASM_BASE64 } from './fast-net-wasm';

export const MATE = 100_000;
const INF = 1e9;
const K = 400;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const P = 1, N = 2, B = 3, R = 4, Q = 5, KING = 6;
const ORDER_VAL = [0, 100, 320, 330, 500, 900, 0];
const N_OFF = [-33, -31, -18, -14, 14, 18, 31, 33];
const B_OFF = [-17, -15, 15, 17];
const R_OFF = [-16, -1, 1, 16];
const K_OFF = [-17, -16, -15, -1, 1, 15, 16, 17];
const WK = 1, WQ = 2, BK = 4, BQ = 8;
const F_NONE = 0, F_EP = 1, F_CASTLE = 2, F_DOUBLE = 3;
const mk = (f: number, t: number, promo = 0, flag = F_NONE) => f | (t << 7) | (promo << 14) | (flag << 17);
export const mFrom = (m: number) => m & 127;
export const mTo = (m: number) => (m >> 7) & 127;
export const mPromo = (m: number) => (m >> 14) & 7;
const mFlag = (m: number) => (m >> 17) & 7;
const nameOf = (sq: number) => String.fromCharCode(97 + (sq & 7)) + String.fromCharCode(49 + (sq >> 4));
const sqOf = (name: string) => (name.charCodeAt(0) - 97) + (name.charCodeAt(1) - 49) * 16;
const CMASK = new Int32Array(128).fill(15);
CMASK[4] = ~(WK | WQ) & 15; CMASK[116] = ~(BK | BQ) & 15; CMASK[0] = ~WQ & 15; CMASK[7] = ~WK & 15; CMASK[112] = ~BQ & 15; CMASK[119] = ~BK & 15;

// Zobrist keys: the same generator, seed and order as net-engine.ts, so hashes are identical
function xorshift(seed: number) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
}
const rnd = xorshift(0x9e3779b9);
const ZP = [new Uint32Array(13 * 128), new Uint32Array(13 * 128)];
const ZC = [new Uint32Array(16), new Uint32Array(16)];
const ZE = [new Uint32Array(128), new Uint32Array(128)];
const ZS = [rnd(), rnd()];
for (const t of [0, 1]) {
  for (let i = 0; i < ZP[t].length; i++) ZP[t][i] = rnd();
  for (let i = 0; i < 16; i++) ZC[t][i] = rnd();
  for (let i = 0; i < 128; i++) ZE[t][i] = rnd();
}
const ZP0 = ZP[0], ZP1 = ZP[1];

const N4_MAGIC = 0x34344e47;

/** network weights: N1-N3 in the format written by gambit/engine/export_ts.py (768 -> h -> 32 -> 1,
 *  side to move only), or N4 by gambit/engine/export_n4.py (two perspectives, king buckets:
 *  buckets*768 -> h per side, [mover, opponent] 2h -> 32 -> 32 -> 1) */
export class Weights {
  readonly h: number;
  readonly n4: boolean;
  readonly nb: number;              // king buckets (1 for N1-N3)
  readonly table: Int32Array;       // N4: bucket of the mirrored own-king square (rank * 8 + file, files a-d)
  readonly w1: Float32Array; readonly b1: Float32Array; readonly w2: Float32Array;
  readonly b2: Float32Array; readonly w3: Float32Array; readonly b3: number;
  readonly b3v: Float32Array; readonly w4: Float32Array; readonly b4: number; // N4 only
  constructor(buf: ArrayBuffer) {
    const head = new Int32Array(buf, 0, Math.min(4, buf.byteLength >> 2));
    let o = 0;
    let f: Float32Array;
    const take = (n: number) => { const a = f.subarray(o, o + n); if (a.length !== n) throw new Error('gambit net: file too short'); o += n; return a; };
    if (head[0] === N4_MAGIC) {
      if (head[1] !== 1) throw new Error(`gambit net: N4 version ${head[1]} not supported`);
      this.n4 = true; this.nb = head[2]; const h = this.h = head[3];
      this.table = new Int32Array(buf.slice(16, 16 + 256));
      f = new Float32Array(buf, 16 + 256);
      this.w1 = take(this.nb * 768 * h); this.b1 = take(h); this.w2 = take(2 * h * 32); this.b2 = take(32);
      this.w3 = take(32 * 32); this.b3v = take(32); this.w4 = take(32); this.b4 = take(1)[0]; this.b3 = 0;
      if (o !== f.length) throw new Error(`gambit net: N4 file has ${f.length - o} extra floats`);
    } else {
      f = new Float32Array(buf);
      const h = (f.length - 65) / 801;
      if (!Number.isInteger(h) || h <= 0) throw new Error(`gambit net: unexpected size ${f.length} floats`);
      this.n4 = false; this.nb = 1; this.h = h; this.table = new Int32Array(64);
      this.w1 = take(768 * h); this.b1 = take(h); this.w2 = take(h * 32); this.b2 = take(32); this.w3 = take(32); this.b3 = take(1)[0];
      this.b3v = new Float32Array(0); this.w4 = new Float32Array(0); this.b4 = 0;
    }
  }
}

/** the network's arithmetic in WebAssembly SIMD (wasm/net.c); one per network, shared by boards in turn */
export class WasmNet {
  readonly h: number;
  private constructor(readonly w: Weights, private ex: WasmExports, readonly accPtr: number, readonly opsPtr: number, readonly ops: Int32Array, readonly quant: boolean) { this.h = w.h; }

  /** `quant` (N4 only, the default for N4): 16-bit integer first and second layers (wasm/net.c,
   *  QA = 512, QB = 4096), about twice as fast; evaluations differ from float by quantization only */
  static async create(w: Weights, quant = w.n4): Promise<WasmNet> {
    const bytes = Uint8Array.from(atob(NET_WASM_BASE64), (c) => c.charCodeAt(0));
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const ex = instance.exports as unknown as WasmExports;
    if (quant) {
      if (!w.n4) throw new Error('gambit engine: quantized evaluation needs an N4 network');
      const h = w.h, QA = 512, QB = 4096;
      const nq = w.w1.length + h + 32 * 2 * h, nf = 32 + 32 * 32 + 32 + 32 + 1;
      const qp = ex.alloc(nq * 2), fp = ex.alloc(nf * 4), accPtr = ex.alloc(MAXL * 2 * h * 2), opsPtr = ex.alloc(4 * 64);
      if (!qp || !fp || !accPtr || !opsPtr) throw new Error('gambit engine: WebAssembly memory');
      const q = new Int16Array(ex.memory.buffer, qp, nq);
      const clip = (x: number) => Math.max(-32767, Math.min(32767, Math.round(x)));
      for (let i = 0; i < w.w1.length; i++) q[i] = clip(w.w1[i] * QA);
      for (let i = 0; i < h; i++) q[w.w1.length + i] = clip(w.b1[i] * QA);
      const o2 = w.w1.length + h; // w2 is [2h][32]; stored transposed, [32][2h]
      for (let i = 0; i < 2 * h; i++) for (let j = 0; j < 32; j++) q[o2 + j * 2 * h + i] = clip(w.w2[i * 32 + j] * QB);
      const f = new Float32Array(ex.memory.buffer, fp, nf);
      f.set(w.b2, 0); f.set(w.w3, 32); f.set(w.b3v, 32 + 1024); f.set(w.w4, 32 + 1024 + 32); f[nf - 1] = w.b4;
      ex.init4q(h, w.nb, qp, fp);
      return new WasmNet(w, ex, accPtr, opsPtr, new Int32Array(ex.memory.buffer, opsPtr, 64), true);
    }
    const parts = w.n4 ? [w.w1, w.b1, w.w2, w.b2, w.w3, w.b3v, w.w4] : [w.w1, w.b1, w.w2, w.b2, w.w3];
    const n = parts.reduce((a, p) => a + p.length, 0) + 1;
    const wp = ex.alloc(n * 4), accPtr = ex.alloc(MAXL * 2 * w.h * 4), opsPtr = ex.alloc(4 * 64);
    if (!wp || !accPtr || !opsPtr) throw new Error('gambit engine: WebAssembly memory');
    const f = new Float32Array(ex.memory.buffer, wp, n);
    let o = 0;
    for (const part of parts) { f.set(part, o); o += part.length; }
    f[o] = w.n4 ? w.b4 : w.b3;
    if (w.n4) ex.init4(w.h, w.nb, wp); else ex.init(w.h, wp);
    return new WasmNet(w, ex, accPtr, opsPtr, new Int32Array(ex.memory.buffer, opsPtr, 64), false);
  }

  acc(L: number, v: number) { return this.accPtr + (L * 2 + v) * this.h * (this.quant ? 2 : 4); }
  refresh(dst: number, n: number) { if (this.quant) this.ex.refreshq(dst, this.opsPtr, n); else this.ex.refresh(dst, this.opsPtr, n); }
  update(dst: number, src: number, n: number) { if (this.quant) this.ex.updateq(dst, src, this.opsPtr, n); else this.ex.update(dst, src, this.opsPtr, n); }
  forward(acc: number) { return this.ex.forward(acc); }
  forward4(stm: number, opp: number) { return this.quant ? this.ex.forward4q(stm, opp) : this.ex.forward4(stm, opp); }
}
interface WasmExports {
  memory: WebAssembly.Memory;
  alloc(bytes: number): number; init(h: number, w: number): void; init4(h: number, nb: number, w: number): void;
  refresh(dst: number, feats: number, n: number): void; update(dst: number, src: number, ops: number, n: number): void;
  forward(acc: number): number; forward4(stm: number, opp: number): number;
  init4q(h: number, nb: number, wq: number, f: number): void; refreshq(dst: number, feats: number, n: number): void;
  updateq(dst: number, src: number, ops: number, n: number): void; forward4q(stm: number, opp: number): number;
}

const MAXL = 300;   // undo levels (search ply plus game moves made on this board)
const MAXD = 8;     // square changes per move (castling changes 4)

export class Board {
  b = new Int8Array(128);
  turn = 1; castling = 0; ep = -1; half = 0;
  kw = -1; kb = -1;
  h0 = 0; h1 = 0;
  cnt = new Int8Array(13); // pieces by code + 6
  sp = 0;
  private dN = new Uint8Array(MAXL);
  private dSq = new Int16Array(MAXL * MAXD);
  private dOld = new Int8Array(MAXL * MAXD);
  private dNew = new Int8Array(MAXL * MAXD);
  private uCast = new Int8Array(MAXL); private uEp = new Int16Array(MAXL); private uHalf = new Int16Array(MAXL);
  private uH0 = new Uint32Array(MAXL); private uH1 = new Uint32Array(MAXL);
  private uKw = new Int16Array(MAXL); private uKb = new Int16Array(MAXL);
  // accumulators: level x point of view (0 white, 1 black) x h
  private acc: Float32Array | null = null;
  private accOk = new Uint8Array(MAXL * 2); // per level and point of view
  // N4: per level and point of view, the king bucket * 2 + mirror flag (0 for N1-N3)
  private kKey = new Int16Array(MAXL * 2);
  private n4 = false;
  private hid = new Float64Array(32); // sums in double precision, as net-engine.ts's locals
  private hid2 = new Float64Array(32);

  private wn: WasmNet | null = null;

  constructor(fen: string, readonly net: Weights | null = null, wasm: WasmNet | null = null) {
    const [place, side, cast, ep, half] = fen.split(' ');
    let r = 7, f = 0;
    for (const ch of place) {
      if (ch === '/') { r--; f = 0; continue; }
      if (ch >= '0' && ch <= '9') { f += Number(ch); continue; }
      const t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1;
      this.b[r * 16 + f] = ch === ch.toLowerCase() ? -t : t;
      f++;
    }
    this.turn = side === 'b' ? -1 : 1;
    this.castling = (cast.includes('K') ? WK : 0) | (cast.includes('Q') ? WQ : 0) | (cast.includes('k') ? BK : 0) | (cast.includes('q') ? BQ : 0);
    this.ep = ep && ep !== '-' ? sqOf(ep) : -1;
    this.half = Number(half ?? 0);
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = this.b[s];
      this.cnt[p + 6]++;
      if (p === KING) this.kw = s; else if (p === -KING) this.kb = s;
    }
    this.rehash();
    this.n4 = !!net?.n4;
    if (this.n4) this.setKeys(0);
    if (wasm) { this.wn = wasm; this.refresh(0, 0); this.refresh(0, 1); }
    else if (net) { this.acc = new Float32Array(MAXL * 2 * net.h); this.refresh(0, 0); this.refresh(0, 1); } // root once; every later level is an update
  }

  private rehash() {
    let a = 0, c = 0;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = this.b[s];
      if (p) { a ^= ZP0[(p + 6) * 128 + s]; c ^= ZP1[(p + 6) * 128 + s]; }
    }
    a ^= ZC[0][this.castling]; c ^= ZC[1][this.castling];
    if (this.ep >= 0) { a ^= ZE[0][this.ep]; c ^= ZE[1][this.ep]; }
    if (this.turn === -1) { a ^= ZS[0]; c ^= ZS[1]; }
    this.h0 = a >>> 0; this.h1 = c >>> 0;
  }

  attacked(sq: number, by: number): boolean {
    const b = this.b;
    const pd = by === 1 ? -16 : 16;
    let s = sq + pd - 1;
    if (!(s & 0x88) && b[s] === P * by) return true;
    s = sq + pd + 1;
    if (!(s & 0x88) && b[s] === P * by) return true;
    const kn = N * by, kg = KING * by;
    for (let i = 0; i < 8; i++) { s = sq + N_OFF[i]; if (!(s & 0x88) && b[s] === kn) return true; }
    for (let i = 0; i < 8; i++) { s = sq + K_OFF[i]; if (!(s & 0x88) && b[s] === kg) return true; }
    const bb = B * by, rr = R * by, qq = Q * by;
    for (let i = 0; i < 4; i++) {
      const d = B_OFF[i];
      for (s = sq + d; !(s & 0x88); s += d) { const p = b[s]; if (p) { if (p === bb || p === qq) return true; break; } }
    }
    for (let i = 0; i < 4; i++) {
      const d = R_OFF[i];
      for (s = sq + d; !(s & 0x88); s += d) { const p = b[s]; if (p) { if (p === rr || p === qq) return true; break; } }
    }
    return false;
  }

  inCheck(): boolean { return this.attacked(this.turn === 1 ? this.kw : this.kb, -this.turn); }

  /** pseudo-legal moves into out[at..], in net-engine.ts's (pawnstorm FastBoard's) order; returns the end */
  pseudo(out: Int32Array, at: number): number {
    const b = this.b, us = this.turn;
    let n = at;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === P) {
        const fwd = 16 * us, startRank = us === 1 ? 1 : 6, lastRank = us === 1 ? 7 : 0;
        const t = s + fwd;
        if (!(t & 0x88) && !b[t]) {
          if (t >> 4 === lastRank) { out[n++] = mk(s, t, Q); out[n++] = mk(s, t, R); out[n++] = mk(s, t, B); out[n++] = mk(s, t, N); }
          else {
            out[n++] = mk(s, t);
            const t2 = t + fwd;
            if (s >> 4 === startRank && !b[t2]) out[n++] = mk(s, t2, 0, F_DOUBLE);
          }
        }
        for (let k = -1; k <= 1; k += 2) {
          const c = s + fwd + k;
          if (c & 0x88) continue;
          if (b[c] * us < 0) {
            if (c >> 4 === lastRank) { out[n++] = mk(s, c, Q); out[n++] = mk(s, c, R); out[n++] = mk(s, c, B); out[n++] = mk(s, c, N); }
            else out[n++] = mk(s, c);
          } else if (c === this.ep) out[n++] = mk(s, c, 0, F_EP);
        }
      } else if (p === N || p === KING) {
        const offs = p === N ? N_OFF : K_OFF;
        for (let i = 0; i < 8; i++) {
          const t = s + offs[i];
          if (!(t & 0x88) && b[t] * us <= 0) out[n++] = mk(s, t);
        }
        if (p === KING) n = this.castles(s, out, n);
      } else {
        const dirs = p === B ? B_OFF : p === R ? R_OFF : K_OFF;
        for (let i = 0; i < dirs.length; i++) {
          const d = dirs[i];
          for (let t = s + d; !(t & 0x88); t += d) {
            if (b[t] * us > 0) break;
            out[n++] = mk(s, t);
            if (b[t]) break;
          }
        }
      }
    }
    return n;
  }

  private castles(s: number, out: Int32Array, n: number): number {
    const us = this.turn, b = this.b, them = -us;
    const home = us === 1 ? 4 : 116;
    if (s !== home) return n;
    const kBit = us === 1 ? WK : BK, qBit = us === 1 ? WQ : BQ;
    if (this.castling & kBit && !b[home + 1] && !b[home + 2] && b[home + 3] === R * us &&
        !this.attacked(home, them) && !this.attacked(home + 1, them) && !this.attacked(home + 2, them)) out[n++] = mk(home, home + 2, 0, F_CASTLE);
    if (this.castling & qBit && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === R * us &&
        !this.attacked(home, them) && !this.attacked(home - 1, them) && !this.attacked(home - 2, them)) out[n++] = mk(home, home - 2, 0, F_CASTLE);
    return n;
  }

  /** legal moves into out[at..]; returns the end */
  legal(out: Int32Array, at: number): number {
    const end = this.pseudo(out, at);
    const us = this.turn;
    let n = at;
    for (let i = at; i < end; i++) {
      const m = out[i];
      this.make(m);
      if (!this.attacked(us === 1 ? this.kw : this.kb, -us)) out[n++] = m;
      this.unmake();
    }
    return n;
  }

  legalList(): number[] { const a = new Int32Array(256); return Array.from(a.subarray(0, this.legal(a, 0))); }

  private set(s: number, np: number) {
    const b = this.b, old = b[s];
    const L = this.sp, i = L * MAXD + this.dN[L]++;
    this.dSq[i] = s; this.dOld[i] = old; this.dNew[i] = np;
    b[s] = np;
    this.cnt[old + 6]--; this.cnt[np + 6]++;
    if (old) { this.h0 ^= ZP0[(old + 6) * 128 + s]; this.h1 ^= ZP1[(old + 6) * 128 + s]; }
    if (np) { this.h0 ^= ZP0[(np + 6) * 128 + s]; this.h1 ^= ZP1[(np + 6) * 128 + s]; }
  }

  make(m: number): void {
    const b = this.b, f = mFrom(m), t = mTo(m), flag = mFlag(m), promo = mPromo(m), us = this.turn;
    const L = ++this.sp;
    this.dN[L] = 0; this.accOk[2 * L] = 0; this.accOk[2 * L + 1] = 0;
    this.uCast[L] = this.castling; this.uEp[L] = this.ep; this.uHalf[L] = this.half;
    this.uH0[L] = this.h0; this.uH1[L] = this.h1; this.uKw[L] = this.kw; this.uKb[L] = this.kb;
    const moving = b[f];
    let captured = b[t];
    this.set(t, promo ? promo * us : moving);
    this.set(f, 0);
    if (flag === F_EP) { const cs = t - 16 * us; captured = b[cs]; this.set(cs, 0); }
    else if (flag === F_CASTLE) {
      if (t > f) { this.set(f + 1, b[f + 3]); this.set(f + 3, 0); } else { this.set(f - 1, b[f - 4]); this.set(f - 4, 0); }
    }
    let h0 = this.h0 ^ ZC[0][this.castling], h1 = this.h1 ^ ZC[1][this.castling];
    if (this.ep >= 0) { h0 ^= ZE[0][this.ep]; h1 ^= ZE[1][this.ep]; }
    this.ep = flag === F_DOUBLE ? f + 16 * us : -1;
    this.half = moving === P || moving === -P || captured ? 0 : this.half + 1;
    this.castling &= CMASK[f] & CMASK[t];
    h0 ^= ZC[0][this.castling]; h1 ^= ZC[1][this.castling];
    if (this.ep >= 0) { h0 ^= ZE[0][this.ep]; h1 ^= ZE[1][this.ep]; }
    h0 ^= ZS[0]; h1 ^= ZS[1];
    this.h0 = h0 >>> 0; this.h1 = h1 >>> 0;
    if (moving === KING) this.kw = t; else if (moving === -KING) this.kb = t;
    if (this.n4) this.setKeys(L);
    this.turn = -us;
  }

  /** pass the move (null-move pruning); undone by unmake() */
  makeNull(): void {
    const L = ++this.sp;
    this.dN[L] = 0; this.accOk[2 * L] = 0; this.accOk[2 * L + 1] = 0;
    this.kKey[2 * L] = this.kKey[2 * L - 2]; this.kKey[2 * L + 1] = this.kKey[2 * L - 1];
    this.uCast[L] = this.castling; this.uEp[L] = this.ep; this.uHalf[L] = this.half;
    this.uH0[L] = this.h0; this.uH1[L] = this.h1; this.uKw[L] = this.kw; this.uKb[L] = this.kb;
    let h0 = this.h0 ^ ZS[0], h1 = this.h1 ^ ZS[1];
    if (this.ep >= 0) { h0 ^= ZE[0][this.ep]; h1 ^= ZE[1][this.ep]; this.ep = -1; }
    this.h0 = h0 >>> 0; this.h1 = h1 >>> 0;
    this.half++;
    this.turn = -this.turn;
  }

  /** after make(): did the side that just moved leave its own king attacked (an illegal move)? */
  leftInCheck(): boolean { return this.attacked(this.turn === 1 ? this.kb : this.kw, this.turn); }

  /** the side to move has a piece other than pawns and king (null move is unsafe without one) */
  hasPieces(): boolean {
    const c = this.cnt, u = this.turn;
    return (c[6 + N * u] + c[6 + B * u] + c[6 + R * u] + c[6 + Q * u]) > 0;
  }

  unmake(): void {
    const L = this.sp, b = this.b;
    for (let k = this.dN[L] - 1; k >= 0; k--) {
      const i = L * MAXD + k, s = this.dSq[i], old = this.dOld[i];
      this.cnt[b[s] + 6]--; this.cnt[old + 6]++;
      b[s] = old;
    }
    this.castling = this.uCast[L]; this.ep = this.uEp[L]; this.half = this.uHalf[L];
    this.h0 = this.uH0[L]; this.h1 = this.uH1[L]; this.kw = this.uKw[L]; this.kb = this.uKb[L];
    this.turn = -this.turn;
    this.sp = L - 1;
  }

  /** chess.js's insufficient-material rule, from piece counts (scan only when no pawn, rook or queen is left) */
  insufficient(): boolean {
    const c = this.cnt;
    if (c[6 + P] || c[6 - P] || c[6 + R] || c[6 - R] || c[6 + Q] || c[6 - Q]) return false;
    const minors = c[6 + N] + c[6 - N] + c[6 + B] + c[6 - B];
    if (minors <= 1) return true;
    if (c[6 + N] || c[6 - N]) return false;
    let colours = 0;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = this.b[s];
      if (p === B || p === -B) colours |= 1 << (((s & 7) + (s >> 4)) % 2);
    }
    return colours !== 3;
  }

  uci(m: number): string { return nameOf(mFrom(m)) + nameOf(mTo(m)) + (mPromo(m) ? ' pnbrqk'[mPromo(m)] : ''); }

  // ---- evaluation ----

  /** N4: king bucket * 2 + mirror flag for both points of view at level L, from the king squares */
  private setKeys(L: number) {
    const t = this.net!.table;
    for (let v = 0; v < 2; v++) {
      const ks = v === 0 ? this.kw : this.kb;
      if (ks < 0) { this.kKey[2 * L + v] = 0; continue; }
      const r = v === 0 ? ks >> 4 : 7 - (ks >> 4), f = ks & 7, mirror = f >= 4 ? 1 : 0;
      this.kKey[2 * L + v] = t[r * 8 + (mirror ? 7 - f : f)] * 2 + mirror;
    }
  }

  private row(p: number, s: number, view: number, key: number): number {
    // input index from `view`'s point of view (view 1 white, -1 black), as in features.py / net4.py
    const own = (p > 0 ? 1 : -1) === view;
    const r = s >> 4, file = (key & 1) ? 7 - (s & 7) : s & 7;
    const sq = (view === 1 ? r : 7 - r) * 8 + file;
    return (key >> 1) * 768 + ((p < 0 ? -p : p) + (own ? 0 : 6) - 1) * 64 + sq;
  }

  /** point of view v's accumulator at level L from scratch; the board must hold level L's position */
  private refresh(L: number, v: number) {
    const view = v === 0 ? 1 : -1, key = this.kKey[2 * L + v];
    if (this.wn) {
      const wn = this.wn;
      let n = 0;
      for (let s = 0; s < 128; s++) {
        if (s & 0x88) { s += 7; continue; }
        const p = this.b[s];
        if (p) wn.ops[n++] = this.row(p, s, view, key);
      }
      wn.refresh(wn.acc(L, v), n);
      this.accOk[2 * L + v] = 1;
      return;
    }
    const net = this.net!, h = net.h, acc = this.acc!, w1 = net.w1;
    const base = (L * 2 + v) * h;
    acc.set(net.b1, base);
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = this.b[s];
      if (!p) continue;
      const ro = this.row(p, s, view, key) * h;
      for (let i = 0; i < h; i++) acc[base + i] += w1[ro + i];
    }
    this.accOk[2 * L + v] = 1;
  }

  /** make both accumulators of the current level (this.sp) valid: from the nearest valid ancestor plus
   *  the recorded square changes, or, when there is none or that side's king bucket changed on the
   *  way (N4), from scratch on the current board */
  private ensure() {
    const top = this.sp;
    for (let v = 0; v < 2; v++) {
      if (this.accOk[2 * top + v]) continue;
      let k = top;
      while (k > 0 && !this.accOk[2 * k + v]) k--;
      let scratch = !this.accOk[2 * k + v]; // the board holds level `top`'s position, not k's
      for (let L = k + 1; L <= top && !scratch; L++) if (this.kKey[2 * L + v] !== this.kKey[2 * L - 2 + v]) scratch = true;
      if (scratch) { this.refresh(top, v); continue; }
      for (let L = k + 1; L <= top; L++) this.apply(L, v);
    }
  }

  private apply(L: number, v: number) {
    const view = v === 0 ? 1 : -1, key = this.kKey[2 * L + v];
    if (this.wn) {
      const wn = this.wn, ops = wn.ops;
      let n = 0;
      for (let k = 0; k < this.dN[L]; k++) {
        const i = L * MAXD + k, s = this.dSq[i], old = this.dOld[i], nw = this.dNew[i];
        if (old) ops[n++] = -1 - this.row(old, s, view, key);
        if (nw) ops[n++] = this.row(nw, s, view, key);
      }
      wn.update(wn.acc(L, v), wn.acc(L - 1, v), n);
      this.accOk[2 * L + v] = 1;
      return;
    }
    const net = this.net!, h = net.h, acc = this.acc!, w1 = net.w1;
    const dst = (L * 2 + v) * h, src = ((L - 1) * 2 + v) * h;
    acc.copyWithin(dst, src, src + h);
    for (let k = 0; k < this.dN[L]; k++) {
      const i = L * MAXD + k, s = this.dSq[i], old = this.dOld[i], nw = this.dNew[i];
      if (old) { const ro = this.row(old, s, view, key) * h; for (let j = 0; j < h; j++) acc[dst + j] -= w1[ro + j]; }
      if (nw) { const ro = this.row(nw, s, view, key) * h; for (let j = 0; j < h; j++) acc[dst + j] += w1[ro + j]; }
    }
    this.accOk[2 * L + v] = 1;
  }

  /** win-probability logit for the side to move */
  logit(): number {
    const stm = this.turn === 1 ? 0 : 1;
    this.ensure();
    if (this.wn) return this.n4 ? this.wn.forward4(this.wn.acc(this.sp, stm), this.wn.acc(this.sp, 1 - stm)) : this.wn.forward(this.wn.acc(this.sp, stm));
    const net = this.net!, h = net.h, acc = this.acc!, w2 = net.w2, hid = this.hid;
    hid.set(net.b2);
    const parts = this.n4 ? 2 : 1;
    for (let part = 0; part < parts; part++) {
      const base = (this.sp * 2 + (part === 0 ? stm : 1 - stm)) * h, wo = part * h;
      for (let i = 0; i < h; i++) {
        let a = acc[base + i];
        if (a <= 0) continue; // clipped ReLU: most inputs are zero, skip them
        if (a > 1) a = 1;
        const o = (wo + i) * 32;
        for (let j = 0; j < 32; j++) hid[j] += a * w2[o + j];
      }
    }
    if (!this.n4) {
      let out = net.b3;
      for (let j = 0; j < 32; j++) { const v = hid[j]; out += (v < 0 ? 0 : v > 1 ? 1 : v) * net.w3[j]; }
      return out;
    }
    const h2 = this.hid2, w3 = net.w3;
    h2.set(net.b3v);
    for (let i = 0; i < 32; i++) {
      let a = hid[i];
      if (a <= 0) continue;
      if (a > 1) a = 1;
      for (let j = 0; j < 32; j++) h2[j] += a * w3[i * 32 + j];
    }
    let out = net.b4;
    for (let j = 0; j < 32; j++) { const v = h2[j]; out += (v < 0 ? 0 : v > 1 ? 1 : v) * net.w4[j]; }
    return out;
  }

  cp(): number { return K * this.logit(); }
}

interface Entry { check: number; depth: number; flag: number; value: number; move: number; }
const EXACT = 0, LOWER = 1, UPPER = 2;
class OutOfNodes extends Error {}
export interface SearchResult { move: number; uci: string; depth: number; score: number; nodes: number; }

const SEG = 256; // move-list slots per ply

function hasLegal(bd: Board, mv: Int32Array, at: number, end: number): boolean {
  for (let i = at; i < end; i++) { bd.make(mv[i]); const bad = bd.leftInCheck(); bd.unmake(); if (!bad) return true; }
  return false;
}

/** alpha-beta search, node-for-node net-engine.ts's Search, on the fast board */
export class Search {
  nodes = 0;
  private tt = new Map<number, Entry>();
  private k0 = new Int32Array(SEG).fill(-1);
  private k1 = new Int32Array(SEG).fill(-1);
  private path: number[] = [];
  private mv = new Int32Array(SEG * SEG);
  private sc = new Float64Array(SEG * SEG);

  constructor(private evaluate: (b: Board) => number, private maxNodes = 200_000, private qDepth = 8, private maxDepth = 64) {}

  private tick() { if (++this.nodes > this.maxNodes) throw new OutOfNodes(); }

  private isCapture(bd: Board, m: number) {
    const t = mTo(m);
    return bd.b[t] !== 0 || (bd.ep === t && (bd.b[mFrom(m)] === P || bd.b[mFrom(m)] === -P));
  }

  /** order mv[at..end) like net-engine.ts: stable sort by score, descending */
  private order(bd: Board, at: number, end: number, ttMove: number, ply: number) {
    const mv = this.mv, sc = this.sc, ka = this.k0[ply], kb = this.k1[ply];
    for (let i = at; i < end; i++) {
      const m = mv[i];
      let s = 0;
      if (m === ttMove) s = 1e7;
      else {
        const victim = Math.abs(bd.b[mTo(m)]);
        if (victim || this.isCapture(bd, m)) s = 1e6 + 10 * ORDER_VAL[victim || 1] - ORDER_VAL[Math.abs(bd.b[mFrom(m)])] / 10;
        else if (mPromo(m)) s = 1e6;
        else if (m === ka || m === kb) s = 1e5;
      }
      // insertion: shift earlier entries with a strictly lower score (keeps equal scores in order)
      let j = i;
      while (j > at && sc[j - 1] < s) { sc[j] = sc[j - 1]; mv[j] = mv[j - 1]; j--; }
      sc[j] = s; mv[j] = m;
    }
  }

  private repeated(h: number): boolean {
    for (let i = this.path.length - 1; i >= 0; i--) if (this.path[i] === h) return true;
    return false;
  }

  private quiesce(bd: Board, alpha: number, beta: number, ply: number, qd: number): number {
    this.tick();
    const inCheck = bd.inCheck();
    const at = ply * SEG, mv = this.mv;
    let end: number;
    if (!inCheck) {
      const stand = this.evaluate(bd);
      if (stand >= beta || qd === 0) return stand;
      if (stand > alpha) alpha = stand;
      const all = bd.pseudo(mv, at);
      end = at;
      for (let i = at; i < all; i++) { const m = mv[i]; if (this.isCapture(bd, m) || mPromo(m)) mv[end++] = m; }
    } else {
      end = bd.pseudo(mv, at);
      if (!hasLegal(bd, mv, at, end)) return -(MATE - ply);
      if (qd === 0) return this.evaluate(bd);
    }
    let best = inCheck ? -INF : alpha;
    this.order(bd, at, end, -1, ply);
    for (let i = at; i < end; i++) {
      bd.make(mv[i]);
      if (bd.leftInCheck()) { bd.unmake(); continue; } // legality checked only for moves actually tried
      let v: number;
      try { v = -this.quiesce(bd, -beta, -alpha, ply + 1, qd - 1); } finally { bd.unmake(); }
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  private negamax(bd: Board, depth: number, alpha: number, beta: number, ply: number): number {
    const h1 = bd.h0;
    if (ply > 0 && (this.repeated(h1) || bd.half >= 100 || bd.insufficient())) return 0;
    if (depth <= 0) return this.quiesce(bd, alpha, beta, ply, this.qDepth);
    this.tick();
    const h2 = bd.h1;
    const e = this.tt.get(h1);
    let ttMove = -1;
    const a0 = alpha;
    if (e && e.check === h2) {
      ttMove = e.move;
      if (e.depth >= depth && ply > 0 && (e.flag === EXACT || (e.flag === LOWER && e.value >= beta) || (e.flag === UPPER && e.value <= alpha))) return e.value;
    }
    const at = ply * SEG, mv = this.mv;
    const end = bd.pseudo(mv, at);
    let best = -INF, bestMove = -1, tried = 0;
    this.order(bd, at, end, ttMove, ply); // a stable sort, so legal moves keep net-engine.ts's order
    this.path.push(h1);
    try {
      for (let i = at; i < end; i++) {
        const m = mv[i];
        const quiet = !this.isCapture(bd, m);
        bd.make(m);
        if (bd.leftInCheck()) { bd.unmake(); continue; }
        tried++;
        let v: number;
        try { v = -this.negamax(bd, depth - 1, -beta, -alpha, ply + 1); } finally { bd.unmake(); }
        if (v > best) { best = v; bestMove = m; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) {
          if (quiet && m !== this.k0[ply] && m !== this.k1[ply]) { this.k1[ply] = this.k0[ply]; this.k0[ply] = m; }
          break;
        }
      }
    } finally { this.path.pop(); }
    if (!tried) return bd.inCheck() ? -(MATE - ply) : 0;
    this.tt.set(h1, { check: h2, depth, flag: best <= a0 ? UPPER : best >= beta ? LOWER : EXACT, value: best, move: bestMove });
    return best;
  }

  best(bd: Board, history: number[] = []): SearchResult {
    this.nodes = 0; this.tt.clear(); this.k0.fill(-1); this.k1.fill(-1);
    const root = new Int32Array(SEG);
    const n = bd.legal(root, 0);
    if (!n) throw new Error('gambit engine: no legal moves');
    let res: SearchResult = { move: root[0], uci: bd.uci(root[0]), depth: 0, score: 0, nodes: 0 };
    for (let d = 1; d <= this.maxDepth; d++) {
      this.path = history.slice();
      let v: number;
      try { v = this.negamax(bd, d, -INF, INF, 0); } catch (e) { if (e instanceof OutOfNodes) break; throw e; }
      const e = this.tt.get(bd.h0);
      if (e) res = { move: e.move, uci: bd.uci(e.move), depth: d, score: v, nodes: this.nodes };
      if (Math.abs(v) > MATE - 1000) break;
    }
    res.nodes = this.nodes;
    return res;
  }
}

const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const MATE_BOUND = MATE - 1000;

/**
 * E4 search: the E3 search plus the standard improvements of classic engines, all on the same
 * evaluation. Principal variation search (null windows after the first move), null-move pruning,
 * late move reductions for quiet moves, a history heuristic for quiet move order, check extensions,
 * mate scores stored relative to the node, and a fixed-size transposition table that is kept across
 * the moves of a game (use one Search4 per game).
 */
/** a transposition table in SharedArrayBuffers, shared by the threads of one search (Lazy SMP).
 *  Entries are written without locks; each carries a check word over its contents, so an entry torn
 *  by two threads writing at once is ignored instead of misread. */
export class SharedTable {
  readonly key: Uint32Array; readonly depth: Int8Array; readonly flag: Uint8Array;
  readonly val: Float64Array; readonly move: Int32Array; readonly chk: Uint32Array;
  constructor(readonly buffers: SharedArrayBuffer[]) {
    const [k, d, f, v, m, c] = buffers;
    this.key = new Uint32Array(k); this.depth = new Int8Array(d); this.flag = new Uint8Array(f);
    this.val = new Float64Array(v); this.move = new Int32Array(m); this.chk = new Uint32Array(c);
  }
  static create(): SharedTable {
    const t = new SharedTable([4, 1, 1, 8, 4, 4].map((b) => new SharedArrayBuffer(b * TT_SIZE)));
    t.depth.fill(-1); t.move.fill(-1);
    return t;
  }
}
const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
/** check word of a table entry (key, depth, flag, move and the value's bits) */
function ttCheck(key: number, depth: number, flag: number, move: number, val: number): number {
  f64[0] = val;
  return (key ^ Math.imul(depth + 129, 0x9e3779b1) ^ Math.imul(flag + 7, 0x85ebca6b) ^ Math.imul(move + 3, 0xc2b2ae35) ^ u32[0] ^ Math.imul(u32[1], 0x27d4eb2f)) >>> 0;
}

export interface Search4Options {
  table?: SharedTable;   // share this table (threads); default: a private table
  stop?: Int32Array;     // threads: stop when stop[0] becomes 1
  depthOffset?: number;  // threads: helpers start iterative deepening deeper, to spread the work
  clock?: () => number;  // a time budget's clock in ms (default performance.now)
  ext?: SearchExt;       // G3: optional search additions (all off by default: the E4 search as measured)
}

/** G3 search additions, each switchable so it can be measured on its own (gambit docs/ENGINE.md) */
export interface SearchExt {
  asp?: boolean;   // aspiration windows at the root from depth 5 (30 cp, widened 4x on a miss)
  rfp?: boolean;   // reverse futility: near the leaves, a static score far above beta returns
  fut?: boolean;   // futility: near the leaves, quiet moves that cannot lift a low static score are skipped
  lmp?: boolean;   // late move pruning: near the leaves, late quiet moves are skipped
  delta?: boolean; // delta pruning in quiescence: captures that cannot bring the score near alpha are skipped
  malus?: boolean; // history malus: quiet moves tried before a cutoff lose history
}
export const EXT_ALL: SearchExt = { asp: true, rfp: true, fut: true, lmp: true, delta: true, malus: true };
/** the set measured to help (G3, docs/ENGINE.md): everything but the history malus, which showed no gain */
export const EXT_RECOMMENDED: SearchExt = { asp: true, rfp: true, fut: true, lmp: true, delta: true };
/** "asp+rfp" -> { asp: true, rfp: true }; "all" and "rec" (recommended) are shorthands; unknown names are refused */
export function parseExt(spec: string): SearchExt {
  const x: SearchExt = {};
  for (const k of spec.split('+').filter(Boolean)) {
    if (k === 'all') Object.assign(x, EXT_ALL);
    else if (k === 'rec') Object.assign(x, EXT_RECOMMENDED);
    else if (k in EXT_ALL) (x as Record<string, boolean>)[k] = true;
    else throw new Error(`unknown search addition: ${k}`);
  }
  return x;
}

export class Search4 {
  nodes = 0;
  private ttKey: Uint32Array;
  private ttDepth: Int8Array;
  private ttFlag: Uint8Array;
  private ttVal: Float64Array;
  private ttMove: Int32Array;
  private ttChk: Uint32Array | null = null;
  private stop: Int32Array | null;
  private depthOffset: number;
  private hist = new Int32Array(128 * 128);
  private k0 = new Int32Array(SEG).fill(-1);
  private k1 = new Int32Array(SEG).fill(-1);
  private path: number[] = [];
  private mv = new Int32Array(SEG * SEG);
  private sc = new Float64Array(SEG * SEG);
  private rootBest = -1;
  private ext: SearchExt;
  private qs = new Int32Array(SEG * 64); // malus: quiet moves tried at each ply before a cutoff
  private deadline = Infinity; // a time budget: stop once the clock passes this, after depth 1
  private clock: () => number;

  constructor(private evaluate: (b: Board) => number, private maxNodes = 200_000, private qDepth = 8, private maxDepth = 64, opts: Search4Options = {}) {
    const t = opts.table;
    if (t) { this.ttKey = t.key; this.ttDepth = t.depth; this.ttFlag = t.flag; this.ttVal = t.val; this.ttMove = t.move; this.ttChk = t.chk; }
    else {
      this.ttKey = new Uint32Array(TT_SIZE); this.ttDepth = new Int8Array(TT_SIZE).fill(-1); this.ttFlag = new Uint8Array(TT_SIZE);
      this.ttVal = new Float64Array(TT_SIZE); this.ttMove = new Int32Array(TT_SIZE).fill(-1);
    }
    this.stop = opts.stop ?? null;
    this.depthOffset = opts.depthOffset ?? 0;
    this.clock = opts.clock ?? (() => performance.now());
    this.ext = opts.ext ?? {};
  }

  /** search for about `ms` milliseconds per move instead of a fixed node budget (null: no time limit).
   *  The node budget still applies; the first iteration always completes. */
  private timeMs: number | null = null;
  setTimeBudget(ms: number | null) { this.timeMs = ms; }

  /** change the node budget (threads: helpers search until told to stop) */
  setMaxNodes(n: number) { this.maxNodes = n; }

  private tick() {
    if (++this.nodes > this.maxNodes) throw new OutOfNodes();
    if ((this.nodes & 1023) === 0) {
      if (this.stop && Atomics.load(this.stop, 0)) throw new OutOfNodes();
      if (this.clock() > this.deadline) throw new OutOfNodes();
    }
  }

  private isCapture(bd: Board, m: number) {
    const t = mTo(m);
    return bd.b[t] !== 0 || (bd.ep === t && (bd.b[mFrom(m)] === P || bd.b[mFrom(m)] === -P));
  }

  private order(bd: Board, at: number, end: number, ttMove: number, ply: number) {
    const mv = this.mv, sc = this.sc, ka = this.k0[ply], kb = this.k1[ply], hist = this.hist;
    for (let i = at; i < end; i++) {
      const m = mv[i];
      let s: number;
      if (m === ttMove) s = 1e7;
      else {
        const victim = Math.abs(bd.b[mTo(m)]);
        if (victim || this.isCapture(bd, m)) s = 1e6 + 10 * ORDER_VAL[victim || 1] - ORDER_VAL[Math.abs(bd.b[mFrom(m)])] / 10;
        else if (mPromo(m)) s = 1e6;
        else if (m === ka) s = 2e5;
        else if (m === kb) s = 1.5e5;
        else s = Math.min(hist[mFrom(m) * 128 + mTo(m)], 1e5 - 1);
      }
      let j = i;
      while (j > at && sc[j - 1] < s) { sc[j] = sc[j - 1]; mv[j] = mv[j - 1]; j--; }
      sc[j] = s; mv[j] = m;
    }
  }

  private repeated(h: number): boolean {
    for (let i = this.path.length - 1; i >= 0; i--) if (this.path[i] === h) return true;
    return false;
  }

  private quiesce(bd: Board, alpha: number, beta: number, ply: number, qd: number): number {
    this.tick();
    if (ply >= SEG - 20) return this.evaluate(bd); // far beyond any real line: keep inside the buffers
    const inCheck = bd.inCheck();
    const at = ply * SEG, mv = this.mv;
    let end: number, stand = -INF;
    if (!inCheck) {
      stand = this.evaluate(bd);
      if (stand >= beta || qd <= 0) return stand;
      if (stand > alpha) alpha = stand;
      const all = bd.pseudo(mv, at);
      end = at;
      for (let i = at; i < all; i++) { const m = mv[i]; if (this.isCapture(bd, m) || mPromo(m)) mv[end++] = m; }
    } else {
      end = bd.pseudo(mv, at);
      if (!hasLegal(bd, mv, at, end)) return -(MATE - ply);
      if (qd <= 0) return this.evaluate(bd);
    }
    let best = inCheck ? -INF : alpha;
    this.order(bd, at, end, -1, ply);
    const delta = this.ext.delta ? stand : -INF; // the stand-pat score (not in check)
    for (let i = at; i < end; i++) {
      if (delta > -INF && !mPromo(mv[i]) && delta + ORDER_VAL[Math.abs(bd.b[mTo(mv[i])]) || 1] + 200 <= alpha) continue;
      bd.make(mv[i]);
      if (bd.leftInCheck()) { bd.unmake(); continue; }
      let v: number;
      try { v = -this.quiesce(bd, -beta, -alpha, ply + 1, qd - 1); } finally { bd.unmake(); }
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  private negamax(bd: Board, depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    const h1 = bd.h0;
    if (ply > 0 && (this.repeated(h1) || bd.half >= 100 || bd.insufficient())) return 0;
    const inCheck = bd.inCheck();
    if (inCheck && ply < 60) depth++; // check extension
    if (depth <= 0) return this.quiesce(bd, alpha, beta, ply, this.qDepth);
    if (ply >= SEG - 20) return this.evaluate(bd);
    this.tick();
    const h2 = bd.h1, slot = h1 & TT_MASK, pv = beta - alpha > 1.01;
    let ttMove = -1;
    const a0 = alpha;
    if (this.ttKey[slot] === h2 && this.ttDepth[slot] >= 0 &&
        (!this.ttChk || this.ttChk[slot] === ttCheck(h2, this.ttDepth[slot], this.ttFlag[slot], this.ttMove[slot], this.ttVal[slot]))) {
      ttMove = this.ttMove[slot];
      if (this.ttDepth[slot] >= depth && ply > 0 && !pv) {
        let v = this.ttVal[slot];
        if (v > MATE_BOUND) v -= ply; else if (v < -MATE_BOUND) v += ply;
        const f = this.ttFlag[slot];
        if (f === EXACT || (f === LOWER && v >= beta) || (f === UPPER && v <= alpha)) return v;
      }
    }
    const x = this.ext;
    let stat = -INF; // static score, for the pruning near the leaves (G3)
    if ((x.rfp || x.fut || x.lmp) && !inCheck && !pv && ply > 0 && depth <= 6) stat = this.evaluate(bd);
    if (x.rfp && stat > -INF && Math.abs(beta) < MATE_BOUND && stat - 90 * depth >= beta) return stat;
    // null move: if passing still holds beta, a real move will too (not in check, not without pieces)
    if (allowNull && !pv && !inCheck && depth >= 3 && ply > 0 && bd.hasPieces()) {
      const r = depth >= 6 ? 3 : 2;
      this.path.push(h1);
      bd.makeNull();
      let v: number;
      try { v = -this.negamax(bd, depth - 1 - r, -beta, -beta + 1, ply + 1, false); } finally { bd.unmake(); this.path.pop(); }
      if (v >= beta) return v > MATE_BOUND ? beta : v;
    }
    const at = ply * SEG, mv = this.mv;
    const end = bd.pseudo(mv, at);
    let best = -INF, bestMove = -1, tried = 0, nq = 0;
    const qb = ply * 64;
    this.order(bd, at, end, ttMove, ply);
    this.path.push(h1);
    try {
      for (let i = at; i < end; i++) {
        const m = mv[i];
        const quiet = !this.isCapture(bd, m) && !mPromo(m);
        bd.make(m);
        if (bd.leftInCheck()) { bd.unmake(); continue; }
        if (quiet && tried > 0 && stat > -INF && depth <= 3 && best > -MATE_BOUND && !bd.inCheck() &&
            ((x.lmp && tried >= 4 + 3 * depth * depth) || (x.fut && stat + 100 + 150 * depth <= alpha))) { bd.unmake(); continue; }
        tried++;
        let v: number;
        try {
          if (tried === 1) v = -this.negamax(bd, depth - 1, -beta, -alpha, ply + 1, true);
          else {
            // late move reduction: quiet, late, not a killer, not giving check
            let r = 0;
            if (depth >= 3 && quiet && tried > 3 && !inCheck && m !== this.k0[ply] && m !== this.k1[ply] && !bd.inCheck())
              r = tried > 8 && depth >= 5 ? 2 : 1;
            v = -this.negamax(bd, depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
            if (r && v > alpha) v = -this.negamax(bd, depth - 1, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha && v < beta) v = -this.negamax(bd, depth - 1, -beta, -alpha, ply + 1, true);
          }
        } finally { bd.unmake(); }
        if (v > best) { best = v; bestMove = m; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) {
          if (quiet) {
            if (m !== this.k0[ply]) { this.k1[ply] = this.k0[ply]; this.k0[ply] = m; }
            this.hist[mFrom(m) * 128 + mTo(m)] += depth * depth;
            if (x.malus) for (let k = 0; k < nq; k++) {
              const q = this.qs[qb + k], hi = mFrom(q) * 128 + mTo(q);
              this.hist[hi] = Math.max(this.hist[hi] - depth * depth, -100_000);
            }
          }
          break;
        }
        if (quiet && x.malus && nq < 64) this.qs[qb + nq++] = m;
      }
    } finally { this.path.pop(); }
    if (!tried) return inCheck ? -(MATE - ply) : 0;
    if (ply === 0) this.rootBest = bestMove;
    if (this.ttKey[slot] !== h2 || depth >= this.ttDepth[slot]) {
      this.ttKey[slot] = h2; this.ttDepth[slot] = Math.min(depth, 127); this.ttMove[slot] = bestMove;
      this.ttFlag[slot] = best <= a0 ? UPPER : best >= beta ? LOWER : EXACT;
      this.ttVal[slot] = best > MATE_BOUND ? best + ply : best < -MATE_BOUND ? best - ply : best;
      if (this.ttChk) this.ttChk[slot] = ttCheck(h2, this.ttDepth[slot], this.ttFlag[slot], this.ttMove[slot], this.ttVal[slot]);
    }
    return best;
  }

  best(bd: Board, history: number[] = []): SearchResult {
    this.nodes = 0; this.k0.fill(-1); this.k1.fill(-1);
    const t0 = this.clock();
    this.deadline = Infinity; // depth 1 always completes
    for (let i = 0; i < this.hist.length; i++) this.hist[i] >>= 2; // age the history
    const root = new Int32Array(SEG);
    const n = bd.legal(root, 0);
    if (!n) throw new Error('gambit engine: no legal moves');
    let res: SearchResult = { move: root[0], uci: bd.uci(root[0]), depth: 0, score: 0, nodes: 0 };
    let prev = 0;
    for (let d = 1 + this.depthOffset; d <= this.maxDepth; d++) {
      this.path = history.slice();
      this.rootBest = -1;
      let v: number;
      try {
        if (this.ext.asp && d >= 5 && Math.abs(prev) < MATE_BOUND) {
          // aspiration: search a narrow window around the last score, widen on a miss
          let w = 30;
          for (;;) {
            const lo = w > 1000 ? -INF : prev - w, hi = w > 1000 ? INF : prev + w;
            v = this.negamax(bd, d, lo, hi, 0, false);
            if ((v <= lo && lo > -INF) || (v >= hi && hi < INF)) { w *= 4; continue; }
            break;
          }
        } else v = this.negamax(bd, d, -INF, INF, 0, false);
      } catch (e) { if (e instanceof OutOfNodes) break; throw e; }
      prev = v;
      if (this.rootBest >= 0) res = { move: this.rootBest, uci: bd.uci(this.rootBest), depth: d, score: v, nodes: this.nodes };
      if (this.timeMs !== null) {
        this.deadline = t0 + this.timeMs;
        if (this.clock() > t0 + this.timeMs / 2) break; // the next depth would not finish in time
      }
      if (Math.abs(v) > MATE_BOUND) break;
    }
    res.nodes = this.nodes;
    return res;
  }
}

/** hashes of the positions before the current one, replayed from the game's UCI moves */
export function historyHashes(uciHistory: string[] | undefined): number[] {
  const out: number[] = [];
  if (!uciHistory?.length) return out;
  const bd = new Board(START);
  const buf = new Int32Array(SEG);
  for (const u of uciHistory) {
    out.push(bd.h0);
    const n = bd.legal(buf, 0);
    let m = -1;
    for (let i = 0; i < n; i++) if (bd.uci(buf[i]) === u) { m = buf[i]; break; }
    if (m < 0) return out;
    bd.make(m);
    if (bd.sp >= MAXL - 80) return out; // very long games: keep room for the search (history kept so far)
  }
  return out;
}

export function makeFastEnginePlayer(net: Weights, id: string, opts: { nodes: number; netFile: string; netSha256?: string; search?: 'e3' | 'e4'; wasm?: boolean; ext?: SearchExt; timeMs?: number }): Player {
  const e4 = opts.search === 'e4';
  const wn: Promise<WasmNet> | null = opts.wasm ? WasmNet.create(net) : null;
  const s4 = e4 ? new Search4((b) => b.cp(), opts.nodes, 8, 64, { ext: opts.ext }) : null; // one per game: its table carries over between moves
  if (s4 && opts.timeMs) s4.setTimeBudget(opts.timeMs);
  return {
    id: `${e4 ? 'e4' : 'fast'}:${id}`,
    kind: 'ladder', // a bot: plays the move it computes, no prompt and no retries
    metadata: () => ({ bot: id, bot_description: `gambit engine (fast board${opts.wasm ? ', WebAssembly SIMD network' : ''}, ${e4 ? 'E4 search' : 'E3 search'}): ${net.h}-unit evaluation network + alpha-beta search, ${opts.nodes} nodes per move${opts.timeMs ? `, ${opts.timeMs} ms per move` : ''}${opts.ext && Object.keys(opts.ext).length ? `, search additions ${Object.keys(opts.ext).join('+')}` : ''}`, engine_nodes: opts.nodes, engine_time_ms: opts.timeMs, engine_search_ext: opts.ext && Object.keys(opts.ext).join('+'), engine_net: opts.netFile, engine_net_sha256: opts.netSha256 }),
    async propose(ctx) {
      const t0 = Date.now();
      const bd = new Board(ctx.fen, net, wn ? await wn : null);
      const r = (s4 ?? new Search((b) => b.cp(), opts.nodes)).best(bd, historyHashes(ctx.uciHistory));
      const san = ctx.legal.find((l) => l.uci === r.uci)?.san;
      if (!san) throw new Error(`gambit engine produced a move the rules reject: ${r.uci}`);
      return { san, reason: `depth ${r.depth}, score ${Math.round(r.score)}, ${r.nodes} nodes`, latencyMs: Date.now() - t0 };
    },
  };
}
