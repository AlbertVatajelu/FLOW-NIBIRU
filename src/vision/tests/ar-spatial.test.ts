/**
 * AR cu planșă: stabilitatea spațială, fără dispozitiv (în Node). Verifică lanțul lume → planșă → cameră → ecran pe o
 * traiectorie de telefon (portret / peisaj, raport video, devicePixelRatio), că aplicarea camerei e idempotentă (nimic
 * nu se aplică de două ori), că netezirea taie tremurul fără să lase ancora mult în urmă când telefonul se mișcă și că
 * după o pierdere a planșei poziția nouă se aplică direct. Nu înlocuiește un test pe un iPhone fizic.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BOARD, BOARD_CENTER, boardAnchor, worldToPaperMm, type BoardPlacement } from '../ar/marker-board';
import { intrinsicsFor } from '../ar/marker-tracker';
import { PoseFilter, mul3, project, rodrigues, type Intrinsics, type Pose, type V3 } from '../ar/pose';
import { applyARCamera, projectionMatrix, screenIntrinsics, viewMatrix } from '../ar/ar-camera';
import { geo } from './helpers';

/** camera care privește centrul planșei de la `dist` mm, înclinată `tiltDeg`, rotită `yawDeg` (ca în tests/ar.test.ts) */
function lookAtBoard(dist: number, tiltDeg: number, yawDeg: number, rollDeg = 0): Pose {
  const target = new THREE.Vector3(BOARD.page.w / 2, BOARD.page.h / 2, 0);
  const tilt = (tiltDeg * Math.PI) / 180, yaw = (yawDeg * Math.PI) / 180;
  const eye = new THREE.Vector3(target.x + dist * Math.sin(tilt) * Math.sin(yaw), target.y + dist * Math.sin(tilt) * Math.cos(yaw), -dist * Math.cos(tilt));
  const zc = target.clone().sub(eye).normalize();
  const up = new THREE.Vector3(0, -1, 0);
  const xc = new THREE.Vector3().crossVectors(zc, up).normalize().negate();
  const yc = new THREE.Vector3().crossVectors(zc, xc);
  let R = [xc.x, xc.y, xc.z, yc.x, yc.y, yc.z, zc.x, zc.y, zc.z];
  if (rollDeg) R = mul3(rodrigues([0, 0, (rollDeg * Math.PI) / 180]), R); // telefonul rotit în jurul axei obiectivului
  const t = [-(R[0] * eye.x + R[1] * eye.y + R[2] * eye.z), -(R[3] * eye.x + R[4] * eye.y + R[5] * eye.z), -(R[6] * eye.x + R[7] * eye.y + R[8] * eye.z)] as V3;
  return { R, t };
}

/** pixelul de pe ecran (px CSS) al unui punct de lume, prin camera Three.js */
function screenOf(cam: THREE.PerspectiveCamera, p: THREE.Vector3, sw: number, sh: number): [number, number] {
  const q = p.clone().project(cam);
  return [(q.x * 0.5 + 0.5) * sw, (-q.y * 0.5 + 0.5) * sh];
}

/** același punct prin camera fizică: lume → foaie (mm) → imagine (K) → ecran (object-fit: cover, centrat) */
function physicalScreenOf(pose: Pose, pl: BoardPlacement, K: Intrinsics, iw: number, ih: number, sw: number, sh: number, p: THREE.Vector3): [number, number] {
  const [x, y, z] = worldToPaperMm(pl, p.x, p.y, p.z);
  const q = project(K, pose, [x, y, z]);
  const k = Math.max(sw / iw, sh / ih), ox = (sw - k * iw) / 2, oy = (sh - k * ih) / 2;
  return [q[0] * k + ox, q[1] * k + oy];
}

/** poziția centrului planșei pe imaginea procesată (px) */
const boardCenterPx = (K: Intrinsics, pose: Pose) => project(K, pose, [BOARD_CENTER[0], BOARD_CENTER[1], 0]);

describe('AR cu planșă · macheta rămâne lipită de foaie', () => {
  const g = geo();
  const pl: BoardPlacement = { mmPerM: BOARD.modelMmPerM * 1.2, theta: 0.3, liftMm: 5, anchor: boardAnchor(g) };
  const pts = [...g.zones.map((z) => new THREE.Vector3(z.center[0], 0, -z.center[1])), ...g.outline.pts.slice(0, 12).map(([E, N]) => new THREE.Vector3(E, 18, -N))];
  // portret și peisaj, pentru imagine și pentru ecran; plus un ecran cu raport diferit de al imaginii (decupare „cover”)
  const setups: { name: string; iw: number; ih: number; sw: number; sh: number }[] = [
    { name: 'telefon în portret (imagine 480×640, ecran 390×844)', iw: 480, ih: 640, sw: 390, sh: 844 },
    { name: 'telefon în peisaj (imagine 640×480, ecran 844×390)', iw: 640, ih: 480, sw: 844, sh: 390 },
    { name: 'imagine în peisaj pe ecran în portret', iw: 640, ih: 360, sw: 390, sh: 844 },
  ];
  for (const s of setups) {
    it(`${s.name}: pe toată traiectoria, fiecare punct al machetei apare unde îl vede camera fizică`, () => {
      const K = intrinsicsFor(s.iw, s.ih, 64);
      const cam = new THREE.PerspectiveCamera();
      let worst = 0;
      for (let i = 0; i < 24; i++) {
        // telefonul se mișcă: distanță, înclinare, ocolire, rotire în jurul obiectivului
        const pose = lookAtBoard(380 + 8 * i, 20 + i, -40 + 3.5 * i, -10 + i);
        applyARCamera(cam, pose, pl, K, s.iw, s.ih, s.sw, s.sh);
        for (const p of pts) {
          const a = screenOf(cam, p, s.sw, s.sh), b = physicalScreenOf(pose, pl, K, s.iw, s.ih, s.sw, s.sh, p);
          worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]));
        }
      }
      expect(worst).toBeLessThan(0.05);
    });
  }

  it('poziția pe foaie a unui punct nu depinde de cameră (mișcarea telefonului nu mută macheta)', () => {
    const p = new THREE.Vector3(g.zones[0].center[0], 0, -g.zones[0].center[1]);
    const ref = worldToPaperMm(pl, p.x, p.y, p.z);
    const K = intrinsicsFor(640, 480, 64);
    const cam = new THREE.PerspectiveCamera();
    for (const pose of [lookAtBoard(400, 10, 0), lookAtBoard(600, 50, 70, 25)]) {
      applyARCamera(cam, pose, pl, K, 640, 480, 844, 390);
      // punctul de lume adus în sistemul camerei fizice (mm) = R · foaie + t: aceeași foaie, oricare ar fi camera
      const V = viewMatrix(pose, pl);
      const v = p.clone().applyMatrix4(V); // vederea Three.js, în „metri de model” (1 = s mm)
      const s = pl.mmPerM;
      const R = pose.R, t = pose.t;
      const phys = [R[0] * ref[0] + R[1] * ref[1] + R[2] * ref[2] + t[0], R[3] * ref[0] + R[4] * ref[1] + R[5] * ref[2] + t[1], R[6] * ref[0] + R[7] * ref[1] + R[8] * ref[2] + t[2]];
      // OpenGL = diag(1, −1, −1) · OpenCV
      expect(v.x * s).toBeCloseTo(phys[0], 6);
      expect(-v.y * s).toBeCloseTo(phys[1], 6);
      expect(-v.z * s).toBeCloseTo(phys[2], 6);
    }
  });

  it('camera aplicată de două ori dă exact aceeași matrice (nicio transformare cumulată), rigidă, cu scara 1', () => {
    const K = intrinsicsFor(640, 480, 64);
    const pose = lookAtBoard(500, 35, 20, 5);
    const cam = new THREE.PerspectiveCamera();
    applyARCamera(cam, pose, pl, K, 640, 480, 390, 844);
    const m1 = cam.matrixWorld.clone(), p1 = cam.projectionMatrix.clone();
    applyARCamera(cam, pose, pl, K, 640, 480, 390, 844);
    applyARCamera(cam, pose, pl, K, 640, 480, 390, 844);
    expect(cam.matrixWorld.equals(m1)).toBe(true);
    expect(cam.projectionMatrix.equals(p1)).toBe(true);
    expect(cam.scale.x).toBeCloseTo(1, 9); expect(cam.scale.y).toBeCloseTo(1, 9); expect(cam.scale.z).toBeCloseTo(1, 9);
    // inversa vederii folosită la randare = vederea calculată
    const I = cam.matrixWorldInverse.clone().multiply(cam.matrixWorld);
    expect(I.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9)).toBe(true);
    expect(cam.matrixWorldInverse.elements.every((v, i) => Math.abs(v - viewMatrix(pose, pl).elements[i]) < 1e-9)).toBe(true);
    // și o actualizare obișnuită a scenei (updateMatrixWorld) nu o recalculează din poziție / rotație
    cam.updateMatrixWorld(true);
    expect(cam.matrixWorld.equals(m1)).toBe(true);
  });

  it('devicePixelRatio nu schimbă proiecția (aceeași imagine la 1×, 2×, 3×)', () => {
    const K = intrinsicsFor(640, 480, 64);
    const P1 = projectionMatrix(screenIntrinsics(K, 640, 480, 390, 844), 390, 844);
    for (const d of [2, 3, 2.625]) {
      const Pd = projectionMatrix(screenIntrinsics(K, 640, 480, 390 * d, 844 * d), 390 * d, 844 * d);
      expect(Pd.elements.every((v, i) => Math.abs(v - P1.elements[i]) < 1e-9)).toBe(true);
    }
  });
});

describe('AR cu planșă · netezirea poziției', () => {
  const K = intrinsicsFor(640, 480, 64);

  /** telefonul se rotește în jurul propriului obiectiv cu `degPerS` (cea mai rapidă mișcare aparentă a foii) */
  function panError(degPerS: number, f = new PoseFilter()): { steady: number; max: number } {
    const base = lookAtBoard(450, 35, 0);
    const errs: number[] = [];
    for (let i = 0; i < 45; i++) {
      const a = ((degPerS * i) / 30) * (Math.PI / 180);
      const Rc = rodrigues([0, a, 0]); // rotația camerei (în cadrul ei)
      const truth: Pose = { R: mul3(Rc, base.R), t: [Rc[0] * base.t[0] + Rc[1] * base.t[1] + Rc[2] * base.t[2], Rc[3] * base.t[0] + Rc[4] * base.t[1] + Rc[5] * base.t[2], Rc[6] * base.t[0] + Rc[7] * base.t[1] + Rc[8] * base.t[2]] };
      const out = f.filter(truth, 1 / 30);
      const p = boardCenterPx(K, truth), q = boardCenterPx(K, out);
      errs.push(Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
    return { steady: errs.slice(20).reduce((s, v) => s + v, 0) / 25, max: Math.max(...errs) };
  }

  it('tremurul (± 3 mm) e redus pe ecran, iar ancora nu rămâne mult în urmă când telefonul se rotește', () => {
    const base = lookAtBoard(500, 30, 0);
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
    const f = new PoseFilter();
    const truthPx = boardCenterPx(K, base);
    const raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 120; i++) {
      const noisy: Pose = { R: mul3(rodrigues([rnd() * 0.004, rnd() * 0.004, rnd() * 0.004]), base.R), t: [base.t[0] + rnd() * 6, base.t[1] + rnd() * 6, base.t[2] + rnd() * 6] };
      const a = boardCenterPx(K, noisy), b = boardCenterPx(K, f.filter(noisy, 1 / 30));
      if (i >= 30) { raw.push(Math.hypot(a[0] - truthPx[0], a[1] - truthPx[1])); out.push(Math.hypot(b[0] - truthPx[0], b[1] - truthPx[1])); }
    }
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    const slow = panError(15), fast = panError(45);
    if (process.env.AR_REPORT) console.log(JSON.stringify({ jitterRawPx: mean(raw), jitterOutPx: mean(out), pan15: slow, pan45: fast }));
    expect(mean(out)).toBeLessThan(mean(raw) / 3);
    // întârzierea ancorei (px în imaginea de 640 px): mică la o rotire lentă, limitată la una rapidă
    expect(slow.steady).toBeLessThan(3);
    expect(fast.steady).toBeLessThan(6);
  });

  it('după o pierdere (filtrul resetat), prima poziție regăsită se aplică exact, fără „zbor”', () => {
    const f = new PoseFilter();
    const a = lookAtBoard(450, 30, 0), b = lookAtBoard(520, 45, 40, 10);
    for (let i = 0; i < 10; i++) f.filter(a, 1 / 30);
    f.reset();
    const out = f.filter(b, 1 / 30);
    expect(out.t).toEqual(b.t);
    expect(out.R).toEqual(b.R);
  });
});
