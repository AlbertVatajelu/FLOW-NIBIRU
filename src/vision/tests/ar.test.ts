/**
 * Teste AR (în Node, fără cameră): planșa e randată sintetic dintr-o poziție CUNOSCUTĂ, detectorul real (js-aruco2)
 * rulează pe imagine, iar poziția estimată se compară cu adevărul. Plus: omografia, filtrul, lanțul cameră → ecran.
 * Aceste teste verifică software-ul; nu înlocuiesc un test pe telefon cu o cameră reală.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AR } from '../vendor/js-aruco2.js';
import { BOARD, boardAnchor, markerCornersMm, worldToPaperMm, type BoardPlacement } from '../ar/marker-board';
import { MarkerDetector } from '../ar/detector';
import { estimateBoardPose, intrinsicsFor } from '../ar/marker-tracker';
import { applyH, homography, PoseFilter, project, rodrigues, rotationAngleDeg, type Intrinsics, type Pose, type V2 } from '../ar/pose';
import { applyARCamera } from '../ar/ar-camera';
import { geo, readJson } from './helpers';

// ---------------------------------------------------------------- planșa, rasterizată analitic
const dict = new AR.Dictionary(BOARD.dictionary);
const cell = BOARD.markerMm / BOARD.cells;
function boardValue(x: number, y: number): number {
  if (x < 0 || y < 0 || x > BOARD.page.w || y > BOARD.page.h) return 105; // masa
  for (const m of BOARD.markers) {
    const x0 = m.c[0] - BOARD.markerMm / 2, y0 = m.c[1] - BOARD.markerMm / 2;
    if (x >= x0 && x < x0 + BOARD.markerMm && y >= y0 && y < y0 + BOARD.markerMm) {
      const cx = Math.floor((x - x0) / cell), cy = Math.floor((y - y0) / cell);
      if (cx === 0 || cy === 0 || cx === BOARD.cells - 1 || cy === BOARD.cells - 1) return 0;
      return dict.codeList[m.id][(cy - 1) * (BOARD.cells - 2) + (cx - 1)] === '1' ? 255 : 0;
    }
  }
  return 245; // hârtia
}

/** imaginea camerei (RGBA) pentru o poziție dată; `occlude` = dreptunghi (px) acoperit, ca o mână */
function renderView(K: Intrinsics, pose: Pose, w: number, h: number, occlude?: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  const R = pose.R, t = pose.t;
  const n = [R[2], R[5], R[8]]; // axa z a planșei, în cameră
  const nt = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
  const ss = [0.25, 0.75];
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    let acc = 0;
    for (const sy of ss) for (const sx of ss) {
      const d = [(u + sx - K.cx) / K.fx, (v + sy - K.cy) / K.fy, 1];
      const lam = nt / (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]);
      const c = [lam * d[0] - t[0], lam * d[1] - t[1], lam * d[2] - t[2]];
      const x = R[0] * c[0] + R[3] * c[1] + R[6] * c[2], y = R[1] * c[0] + R[4] * c[1] + R[7] * c[2];
      acc += lam > 0 ? boardValue(x, y) : 105;
    }
    let g = acc / 4;
    if (occlude && u >= occlude[0] && u < occlude[2] && v >= occlude[1] && v < occlude[3]) g = 60;
    const i = (v * w + u) * 4; data[i] = data[i + 1] = data[i + 2] = g; data[i + 3] = 255;
  }
  return data;
}

/** o poziție de cameră care privește centrul planșei de la distanța `dist` (mm), înclinată `tiltDeg`, rotită `yawDeg` */
function lookAtBoard(dist: number, tiltDeg: number, yawDeg: number): Pose {
  const target = new THREE.Vector3(BOARD.page.w / 2, BOARD.page.h / 2, 0);
  const tilt = (tiltDeg * Math.PI) / 180, yaw = (yawDeg * Math.PI) / 180;
  // camera deasupra foii (z negativ = deasupra, fiindcă z intră în hârtie), spre „jos” pe pagină
  const eye = new THREE.Vector3(target.x + dist * Math.sin(tilt) * Math.sin(yaw), target.y + dist * Math.sin(tilt) * Math.cos(yaw), -dist * Math.cos(tilt));
  const zc = target.clone().sub(eye).normalize(); // înainte
  const up = new THREE.Vector3(0, -1, 0); // sus în imagine = spre capătul de sus al paginii
  const xc = new THREE.Vector3().crossVectors(zc, up).normalize().negate();
  const yc = new THREE.Vector3().crossVectors(zc, xc);
  // R: rânduri = axele camerei exprimate în planșă
  const R = [xc.x, xc.y, xc.z, yc.x, yc.y, yc.z, zc.x, zc.y, zc.z];
  const t = [-(R[0] * eye.x + R[1] * eye.y + R[2] * eye.z), -(R[3] * eye.x + R[4] * eye.y + R[5] * eye.z), -(R[6] * eye.x + R[7] * eye.y + R[8] * eye.z)] as [number, number, number];
  return { R, t };
}

const W = 640, H = 480;
const K = intrinsicsFor(W, H, 64);
const det = new MarkerDetector(BOARD.dictionary, BOARD.markers.map((m) => m.id));

describe('AR · planșa și markerele', () => {
  it('fișierul generat (public/markers/board.json) corespunde specificației din cod', () => {
    const b = readJson<{ markerMm: number; markers: { id: number; c: number[] }[]; modelMmPerM: number; dictionary: string; outlineMm: number[][] }>('public/flow-vision/markers/board.json');
    expect(b.dictionary).toBe(BOARD.dictionary);
    expect(b.markerMm).toBe(BOARD.markerMm);
    expect(b.modelMmPerM).toBe(BOARD.modelMmPerM);
    expect(b.markers).toEqual(BOARD.markers.map((m) => ({ id: m.id, c: [...m.c] })));
    // conturul tipărit = proiecția aplicației (aceeași ancoră, aceeași orientare, aceeași scară)
    const g = geo();
    const pl: BoardPlacement = { mmPerM: BOARD.modelMmPerM, theta: 0, liftMm: 0, anchor: boardAnchor(g) };
    g.outline.pts.forEach(([E, N], i) => {
      const [x, y, z] = worldToPaperMm(pl, E, 0, -N);
      expect(Math.abs(x - b.outlineMm[i][0])).toBeLessThan(0.01);
      expect(Math.abs(y - b.outlineMm[i][1])).toBeLessThan(0.01);
      expect(Math.abs(z)).toBeLessThan(1e-9);
    });
  });

  it('incinta tipărită stă între markere, fără să atingă zonele lor de liniște', () => {
    const b = readJson<{ outlineMm: number[][] }>('public/flow-vision/markers/board.json');
    for (const m of BOARD.markers) {
      const r = BOARD.markerMm / 2 + cell;
      for (const [x, y] of b.outlineMm) expect(Math.abs(x - m.c[0]) > r || Math.abs(y - m.c[1]) > r).toBe(true);
    }
  });

  it('colțurile detectorului vin în ordinea așteptată (stânga-sus, dreapta-sus, dreapta-jos, stânga-jos)', () => {
    const pose = lookAtBoard(420, 0.001, 0);
    const found = det.detect(W, H, renderView(K, pose, W, H));
    expect(found.map((m) => m.id).sort()).toEqual([11, 22, 33, 44]);
    for (const m of found) {
      const truth = markerCornersMm(m.id)!.map((c) => project(K, pose, [c[0], c[1], 0]));
      m.corners.forEach((c, k) => expect(Math.hypot(c[0] - truth[k][0], c[1] - truth[k][1])).toBeLessThan(1.5));
    }
  });
});

describe('AR · poziția din imagine (detector real pe imagini sintetice)', () => {
  it('colțurile nu au abatere sistematică (convenția de pixel e corectată)', () => {
    for (const [d, tl, yw] of [[420, 0.001, 0], [500, 40, 15], [450, 55, -35]] as [number, number, number][]) {
      const pose = lookAtBoard(d, tl, yw);
      let sx = 0, sy = 0, n = 0;
      for (const m of det.detect(W, H, renderView(K, pose, W, H))) {
        const truth = markerCornersMm(m.id)!.map((c) => project(K, pose, [c[0], c[1], 0]));
        m.corners.forEach((c, k) => { sx += c[0] - truth[k][0]; sy += c[1] - truth[k][1]; n++; });
      }
      expect(n).toBe(16);
      expect(Math.abs(sx / n)).toBeLessThan(0.15);
      expect(Math.abs(sy / n)).toBeLessThan(0.15);
    }
  });

  const cases: [string, number, number, number][] = [
    ['de sus, 45 cm', 450, 5, 0],
    ['oblic 40°, 50 cm', 500, 40, 15],
    ['oblic 55°, 45 cm, rotit', 450, 55, -35],
    ['departe, 80 cm', 800, 30, 0],
  ];
  for (const [name, dist, tilt, yaw] of cases) {
    it(name, () => {
      const truth = lookAtBoard(dist, tilt, yaw);
      const found = det.detect(W, H, renderView(K, truth, W, H));
      expect(found.length).toBeGreaterThanOrEqual(3);
      const r = estimateBoardPose(found, K, null);
      expect(r.pose, r.reason).not.toBeNull();
      expect(r.rms).toBeLessThan(1.0);
      expect(rotationAngleDeg(r.pose!.R, truth.R)).toBeLessThan(1.0);
      const dt = Math.hypot(r.pose!.t[0] - truth.t[0], r.pose!.t[1] - truth.t[1], r.pose!.t[2] - truth.t[2]);
      expect(dt / dist).toBeLessThan(0.01);
    });
  }

  it('un marker acoperit (mâna): poziția rămâne corectă din celelalte', () => {
    const truth = lookAtBoard(480, 35, 10);
    const tl = project(K, truth, [36, 36, 0]);
    const found = det.detect(W, H, renderView(K, truth, W, H, [tl[0] - 60, tl[1] - 60, tl[0] + 60, tl[1] + 60]));
    expect(found.map((m) => m.id)).not.toContain(11);
    const r = estimateBoardPose(found, K, null);
    expect(r.pose).not.toBeNull();
    expect(rotationAngleDeg(r.pose!.R, truth.R)).toBeLessThan(2);
  });

  it('fără planșă în imagine: nicio poziție (nu inventăm o ancoră)', () => {
    const data = new Uint8ClampedArray(W * H * 4).fill(128);
    const found = det.detect(W, H, data);
    expect(found).toEqual([]);
    expect(estimateBoardPose(found, K, null).pose).toBeNull();
  });
});

describe('AR · matematică', () => {
  it('omografia DLT recuperează o transformare exactă', () => {
    const Ht = [1.2, 0.1, 30, -0.05, 0.9, 12, 0.0004, -0.0002, 1];
    const src: V2[] = [[0, 0], [297, 0], [297, 210], [0, 210], [100, 50], [200, 160]];
    const dst = src.map((p) => applyH(Ht, p));
    const Hc = homography(src, dst)!;
    for (const p of src) { const a = applyH(Hc, p), b = applyH(Ht, p); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6); }
  });

  it('filtrul de poziție reduce tremurul și urmărește o mișcare reală', () => {
    const f = new PoseFilter();
    const base = lookAtBoard(500, 30, 0);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
    const raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 90; i++) {
      const noisy: Pose = { R: base.R, t: [base.t[0] + rnd() * 6, base.t[1] + rnd() * 6, base.t[2] + rnd() * 6] };
      raw.push(noisy.t[0]); out.push(f.filter(noisy, 1 / 30).t[0]);
    }
    const sd = (a: number[]) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
    expect(sd(out.slice(30))).toBeLessThan(sd(raw.slice(30)) / 3);
    // un salt real de 60 mm e urmat în mai puțin de 0,5 s
    let x = 0; for (let i = 0; i < 15; i++) x = f.filter({ R: base.R, t: [base.t[0] + 60, base.t[1], base.t[2]] }, 1 / 30).t[0];
    expect(Math.abs(x - (base.t[0] + 60))).toBeLessThan(6);
  });

  it('rodrigues ↔ rotație', () => {
    const R = rodrigues([0.3, -0.2, 0.9]);
    expect(rotationAngleDeg(R, R)).toBeLessThan(1e-6);
  });

  it('lanțul complet lume → ecran: un punct al incintei apare unde îl pune camera fizică', () => {
    const g = geo();
    const pose = lookAtBoard(520, 38, 20);
    const pl: BoardPlacement = { mmPerM: BOARD.modelMmPerM * 1.3, theta: 0.4, liftMm: 8, anchor: boardAnchor(g) };
    const cam = new THREE.PerspectiveCamera();
    const sw = 390, sh = 844; // ecran de telefon în portret; imaginea 640×480 e decupată „cover”
    applyARCamera(cam, pose, pl, K, W, H, sw, sh);
    const k = Math.max(sw / W, sh / H), ox = (sw - k * W) / 2, oy = (sh - k * H) / 2;
    for (const [E, N] of g.outline.pts.slice(0, 20)) {
      for (const Y of [0, 25]) {
        // Three.js: lume → ecran
        const p = new THREE.Vector3(E, Y, -N).project(cam);
        const sx = (p.x * 0.5 + 0.5) * sw, sy = (-p.y * 0.5 + 0.5) * sh;
        // camera fizică: punctul de pe foaie (mm), proiectat cu K, apoi decupat pe ecran
        const [x, y, z] = worldToPaperMm(pl, E, Y, -N);
        const q = project(K, pose, [x, y, z]);
        expect(Math.hypot(sx - (q[0] * k + ox), sy - (q[1] * k + oy))).toBeLessThan(0.05);
      }
    }
  });
});

