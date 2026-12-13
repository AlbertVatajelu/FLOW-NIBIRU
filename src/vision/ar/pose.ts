/**
 * Matematica poziționării AR (fără dependențe, testabilă în Node).
 *
 * Convenția camerei (ca în OpenCV): X_cam = R · X_plansa + t; axa X spre dreapta, Y în jos, Z înainte.
 * Planșa (markerul tipărit) e planul z = 0, în milimetri: x spre dreapta, y în jos pe pagină, z în hârtie.
 *
 * Pași: omografie (DLT normalizat, toate colțurile vizibile) → poziție inițială din omografie → rafinare
 * Levenberg–Marquardt pe eroarea de reproiecție → filtrare temporală (1€) pentru stabilitate.
 */

export type V2 = [number, number];
export type V3 = [number, number, number];
/** matrice 3×3, pe rânduri */
export type M3 = number[];
export interface Intrinsics { fx: number; fy: number; cx: number; cy: number }
export interface Pose { R: M3; t: V3 }

// ---------------------------------------------------------------- algebră mică
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

export const mul3 = (A: M3, B: M3): M3 => {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return o;
};
export const mulV = (A: M3, v: V3): V3 => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
export const transpose3 = (A: M3): M3 => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function invert3(A: M3): M3 | null {
  const [a, b, c, d, e, f, g, h, i] = A;
  const co = [e * i - f * h, -(d * i - f * g), d * h - e * g];
  const det = a * co[0] + b * co[1] + c * co[2];
  if (Math.abs(det) < 1e-15) return null;
  const inv = [co[0], -(b * i - c * h), b * f - c * e, co[1], a * i - c * g, -(a * f - c * d), co[2], -(a * h - b * g), a * e - b * d];
  return inv.map((v) => v / det);
}

// ---------------------------------------------------------------- omografie
function normalizer(pts: V2[]): { T: M3; p: V2[] } {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  const md = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / n || 1;
  const k = Math.SQRT2 / md;
  return { T: [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1], p: pts.map((q) => [k * (q[0] - mx), k * (q[1] - my)] as V2) };
}

/** omografia H (3×3, h33 = 1) cu dst ≈ H·src, prin DLT normalizat (Hartley) și cele mai mici pătrate */
export function homography(src: V2[], dst: V2[]): M3 | null {
  if (src.length < 4 || src.length !== dst.length) return null;
  const S = normalizer(src), D = normalizer(dst);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const acc = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) { Atb[i] += row[i] * rhs; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; }
  };
  for (let i = 0; i < src.length; i++) {
    const [x, y] = S.p[i], [u, v] = D.p[i];
    acc([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    acc([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solveLinear(AtA, Atb);
  if (!h) return null;
  const Hn: M3 = [...h, 1];
  const Dinv = invert3(D.T);
  if (!Dinv) return null;
  const H = mul3(mul3(Dinv, Hn), S.T);
  return H.map((v) => v / H[8]);
}

export function applyH(H: M3, p: V2): V2 {
  const w = H[6] * p[0] + H[7] * p[1] + H[8];
  return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w];
}

// ---------------------------------------------------------------- rotații
export function rodrigues(r: V3): M3 {
  const th = norm(r);
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = scale(r, 1 / th), c = Math.cos(th), s = Math.sin(th), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}

export function rotToVec(R: M3): V3 {
  const tr = R[0] + R[4] + R[8];
  const c = Math.min(1, Math.max(-1, (tr - 1) / 2));
  const th = Math.acos(c);
  if (th < 1e-9) return [0, 0, 0];
  if (Math.PI - th < 1e-6) {
    // ≈ 180°: axa din diagonala lui (R + I)/2
    const xx = Math.sqrt(Math.max(0, (R[0] + 1) / 2)), yy = Math.sqrt(Math.max(0, (R[4] + 1) / 2)), zz = Math.sqrt(Math.max(0, (R[8] + 1) / 2));
    const ax: V3 = xx >= yy && xx >= zz ? [xx, R[1] / (2 * xx), R[2] / (2 * xx)] : yy >= zz ? [R[1] / (2 * yy), yy, R[5] / (2 * yy)] : [R[2] / (2 * zz), R[5] / (2 * zz), zz];
    return scale(ax, th / norm(ax));
  }
  const k = th / (2 * Math.sin(th));
  return [(R[7] - R[5]) * k, (R[2] - R[6]) * k, (R[3] - R[1]) * k];
}

/** cea mai apropiată rotație (ortonormalizare simetrică a primelor două coloane) */
function orthonormalColumns(r1: V3, r2: V3): M3 {
  const a = scale(r1, 1 / norm(r1)), b = scale(r2, 1 / norm(r2));
  const c = scale([a[0] + b[0], a[1] + b[1], a[2] + b[2]], 1);
  const d = cross(a, b);
  const cn = scale(c, 1 / norm(c)), dn = cross(cn, scale(d, 1 / norm(d)));
  // a' și b' la ±45° de bisectoare, ortogonale între ele
  const ap: V3 = scale([cn[0] + dn[0], cn[1] + dn[1], cn[2] + dn[2]], Math.SQRT1_2);
  const bp: V3 = scale([cn[0] - dn[0], cn[1] - dn[1], cn[2] - dn[2]], Math.SQRT1_2);
  const cp = cross(ap, bp);
  return [ap[0], bp[0], cp[0], ap[1], bp[1], cp[1], ap[2], bp[2], cp[2]];
}

// ---------------------------------------------------------------- poziția
export function project(K: Intrinsics, pose: Pose, X: V3): V2 {
  const c = mulV(pose.R, X);
  const z = c[2] + pose.t[2];
  return [K.fx * (c[0] + pose.t[0]) / z + K.cx, K.fy * (c[1] + pose.t[1]) / z + K.cy];
}

export function rmsError(K: Intrinsics, pose: Pose, obj: V2[], img: V2[]): number {
  let s = 0;
  for (let i = 0; i < obj.length; i++) { const p = project(K, pose, [obj[i][0], obj[i][1], 0]); s += (p[0] - img[i][0]) ** 2 + (p[1] - img[i][1]) ** 2; }
  return Math.sqrt(s / Math.max(1, obj.length));
}

/** poziția inițială dintr-o omografie planșă → imagine */
export function poseFromHomography(H: M3, K: Intrinsics): Pose | null {
  const Kinv: M3 = [1 / K.fx, 0, -K.cx / K.fx, 0, 1 / K.fy, -K.cy / K.fy, 0, 0, 1];
  const B = mul3(Kinv, H);
  let h1: V3 = [B[0], B[3], B[6]], h2: V3 = [B[1], B[4], B[7]], h3: V3 = [B[2], B[5], B[8]];
  const lam = 2 / (norm(h1) + norm(h2));
  if (!isFinite(lam)) return null;
  h1 = scale(h1, lam); h2 = scale(h2, lam); h3 = scale(h3, lam);
  if (h3[2] < 0) { h1 = scale(h1, -1); h2 = scale(h2, -1); h3 = scale(h3, -1); }
  return { R: orthonormalColumns(h1, h2), t: h3 };
}

/** rafinare Levenberg–Marquardt a poziției (6 parametri) pe eroarea de reproiecție */
export function refinePose(K: Intrinsics, init: Pose, obj: V2[], img: V2[], iters = 10): Pose {
  let p = [...rotToVec(init.R), ...init.t];
  const res = (q: number[]) => {
    const pose: Pose = { R: rodrigues([q[0], q[1], q[2]]), t: [q[3], q[4], q[5]] };
    const r: number[] = [];
    for (let i = 0; i < obj.length; i++) { const pr = project(K, pose, [obj[i][0], obj[i][1], 0]); r.push(pr[0] - img[i][0], pr[1] - img[i][1]); }
    return r;
  };
  const cost = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let r = res(p), c = cost(r), lambda = 1e-3;
  for (let it = 0; it < iters; it++) {
    const J: number[][] = r.map(() => new Array(6).fill(0));
    for (let k = 0; k < 6; k++) {
      const eps = k < 3 ? 1e-6 : Math.max(1e-4, Math.abs(p[k]) * 1e-6);
      const q = p.slice(); q[k] += eps;
      const rq = res(q);
      for (let i = 0; i < r.length; i++) J[i][k] = (rq[i] - r[i]) / eps;
    }
    const JtJ = Array.from({ length: 6 }, () => new Array(6).fill(0)), Jtr = new Array(6).fill(0);
    for (let i = 0; i < r.length; i++) for (let a = 0; a < 6; a++) { Jtr[a] += J[i][a] * r[i]; for (let b = 0; b < 6; b++) JtJ[a][b] += J[i][a] * J[i][b]; }
    let improved = false;
    for (let tries = 0; tries < 6 && !improved; tries++) {
      const A = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) : v)));
      const d = solveLinear(A, Jtr.map((v) => -v));
      if (!d) { lambda *= 10; continue; }
      const q = p.map((v, k) => v + d[k]);
      const rq = res(q), cq = cost(rq);
      if (cq < c) { p = q; r = rq; c = cq; lambda = Math.max(1e-7, lambda / 10); improved = true; } else lambda *= 10;
    }
    if (!improved || c < 1e-10) break;
  }
  return { R: rodrigues([p[0], p[1], p[2]]), t: [p[3], p[4], p[5]] };
}

/**
 * Poziția camerei față de planșă din corespondențe (milimetri ↔ pixeli). Încearcă pornirea din omografie și, dacă
 * există, din poziția anterioară (continuitate în timp: evită „răsturnarea” pe planuri văzute din față).
 */
export function solvePlanarPose(K: Intrinsics, obj: V2[], img: V2[], prev?: Pose | null): { pose: Pose; rms: number } | null {
  if (obj.length < 4) return null;
  const H = homography(obj, img);
  const h0 = H ? poseFromHomography(H, K) : null;
  const fromH = h0 ? refinePose(K, h0, obj, img) : null;
  const fromPrev = prev ? refinePose(K, prev, obj, img) : null;
  const ok = (p: Pose | null) => !!p && p.t[2] > 0 && p.t.every(Number.isFinite);
  const eH = ok(fromH) ? rmsError(K, fromH!, obj, img) : Infinity;
  const eP = ok(fromPrev) ? rmsError(K, fromPrev!, obj, img) : Infinity;
  if (!isFinite(eH) && !isFinite(eP)) return null;
  // preferință pentru continuitate: soluția pornită din poziția anterioară câștigă dacă e aproape la fel de bună
  if (isFinite(eP) && eP <= eH * 1.15 + 0.3) return { pose: fromPrev!, rms: eP };
  return { pose: fromH!, rms: eH };
}

// ---------------------------------------------------------------- filtrul 1€ (Casiez et al., 2012)
export class OneEuro {
  private x: number | null = null; private dx = 0;
  constructor(public minCutoff = 1, public beta = 0, public dCutoff = 1) {}
  private alpha(cutoff: number, dt: number) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  reset() { this.x = null; this.dx = 0; }
  filter(v: number, dt: number): number {
    if (this.x === null || dt <= 0) { this.x = v; return v; }
    const d = (v - this.x) / dt;
    this.dx += this.alpha(this.dCutoff, dt) * (d - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += this.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
}

type Q = [number, number, number, number]; // x, y, z, w
function matToQuat(R: M3): Q {
  const tr = R[0] + R[4] + R[8];
  let q: Q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s, 0.25 * s]; }
  else if (R[0] > R[4] && R[0] > R[8]) { const s = Math.sqrt(1 + R[0] - R[4] - R[8]) * 2; q = [0.25 * s, (R[1] + R[3]) / s, (R[2] + R[6]) / s, (R[7] - R[5]) / s]; }
  else if (R[4] > R[8]) { const s = Math.sqrt(1 + R[4] - R[0] - R[8]) * 2; q = [(R[1] + R[3]) / s, 0.25 * s, (R[5] + R[7]) / s, (R[2] - R[6]) / s]; }
  else { const s = Math.sqrt(1 + R[8] - R[0] - R[4]) * 2; q = [(R[2] + R[6]) / s, (R[5] + R[7]) / s, 0.25 * s, (R[3] - R[1]) / s]; }
  const n = Math.hypot(...q); return q.map((v) => v / n) as Q;
}
function quatToMat([x, y, z, w]: Q): M3 {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
function slerp(a: Q, b: Q, k: number): Q {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb = d < 0 ? (b.map((v) => -v) as Q) : b; d = Math.abs(d);
  if (d > 0.9995) { const q = a.map((v, i) => v + (bb[i] - v) * k) as Q; const n = Math.hypot(...q); return q.map((v) => v / n) as Q; }
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - k) * th) / s, wb = Math.sin(k * th) / s;
  return a.map((v, i) => wa * v + wb * bb[i]) as Q;
}

/**
 * Netezirea poziției: 1€ pe translație (mm) și o interpolare sferică adaptivă pe rotație. Mișcările lente sunt
 * filtrate puternic (tremurul dispare), cele rapide trec aproape nefiltrate (fără întârziere vizibilă).
 * Translația: frecvența minimă 0,5 Hz (tremurul pe loc), β = 0,04 / (mm/s). Cu vechiul β = 0,004, o rotire lentă a
 * telefonului (15°/s) lăsa centrul planșei ~9 px în urmă în imaginea de 640 px, iar una rapidă (45°/s) ~40 px: macheta
 * „aluneca” pe foaie. Acum: ~2 px, respectiv ~3 px, cu tremurul pe ecran tot de ~3,7 ori mai mic (tests/ar-spatial.test.ts).
 */
export class PoseFilter {
  private ft = [new OneEuro(0.5, 0.04, 0.7), new OneEuro(0.5, 0.04, 0.7), new OneEuro(0.5, 0.04, 0.7)];
  private q: Q | null = null;
  constructor(public minCutoffRot = 1.4, public betaRot = 0.7) {}
  reset() { this.ft.forEach((f) => f.reset()); this.q = null; }
  filter(p: Pose, dt: number): Pose {
    const t: V3 = [this.ft[0].filter(p.t[0], dt), this.ft[1].filter(p.t[1], dt), this.ft[2].filter(p.t[2], dt)];
    const qn = matToQuat(p.R);
    if (!this.q || dt <= 0) { this.q = qn; return { R: p.R.slice(), t }; }
    const d = Math.min(1, Math.abs(this.q[0] * qn[0] + this.q[1] * qn[1] + this.q[2] * qn[2] + this.q[3] * qn[3]));
    const angSpeed = (2 * Math.acos(d)) / dt; // rad/s
    const cutoff = this.minCutoffRot + this.betaRot * angSpeed;
    const k = 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.q = slerp(this.q, qn, k);
    return { R: quatToMat(this.q), t };
  }
}

/** unghiul (grade) dintre două rotații */
export function rotationAngleDeg(A: M3, B: M3): number {
  const D = mul3(transpose3(A), B);
  return (Math.acos(Math.min(1, Math.max(-1, (D[0] + D[4] + D[8] - 1) / 2))) * 180) / Math.PI;
}

export const _internal = { cross, dot, norm, sub };
