/**
 * AR pe masă (WebXR): calculele pure din src/ar/xr-table.ts. Sesiunea însăși cere un telefon cu ARCore și nu se
 * poate rula aici; aceste teste verifică scara, orientarea, camera mutată în sistemul machetei și gesturile.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boardAnchor, BOARD_PHI0 } from '../ar/marker-board';
import {
  clampScale, defaultScale, facingYaw, isUpwardSurface, modelCameraMatrix, pinchTwist, placementMatrix, PLINTH_LIFT, PLINTH_MARGIN,
  rayToPlaneY, SCALE_MAX, SCALE_MIN, setDepthRange, TABLE_SPAN_M, twoFinger, venueFrame, type PlacementBase,
} from '../ar/xr-table';
import { geo } from './helpers';

const g = geo();
const vf = venueFrame(g.outline.pts, BOARD_PHI0);
const base: PlacementBase = { s0: defaultScale(vf.span), ax: vf.cx, az: vf.cz, lift: PLINTH_LIFT };
const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('macheta pe masă: dimensiuni', () => {
  it('ancora e aceeași cu a planșei-marker (centrul dreptunghiului incintei, orientat φ₀)', () => {
    const a = boardAnchor(g);
    near(vf.cx, a.X, 1e-6); near(vf.cz, a.Z, 1e-6);
  });

  it('scara implicită: incinta ≈ 0,8 m pe latura mare, adică ≈ 1/900', () => {
    expect(vf.span).toBeGreaterThan(500); expect(vf.span).toBeLessThan(900);
    near(vf.span * base.s0, TABLE_SPAN_M, 1e-9);
    expect(1 / base.s0).toBeGreaterThan(700); expect(1 / base.s0).toBeLessThan(1100);
    // soclul are marginea de 14 m pe fiecare parte
    expect(Math.max(vf.w, vf.d)).toBeCloseTo(vf.span + 2 * PLINTH_MARGIN, 6);
  });

  it('scara aleasă cu două degete rămâne între 0,3× și 3×', () => {
    expect(clampScale(0.01)).toBe(SCALE_MIN); expect(clampScale(10)).toBe(SCALE_MAX); expect(clampScale(1.4)).toBe(1.4);
  });
});

describe('așezarea pe masă', () => {
  it('„josul” planșei (latura de jos a hărții) e întors spre utilizator', () => {
    const sheetDown = new THREE.Vector3(-Math.sin(BOARD_PHI0), 0, Math.cos(BOARD_PHI0));
    for (const [cx, cz] of [[0, 1], [1, 0], [-0.7, -0.2], [0.3, -2]]) {
      const hit = { x: 0.1, z: -0.4 };
      const yaw = facingYaw({ x: cx, z: cz }, hit);
      const d = sheetDown.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(yaw));
      const want = new THREE.Vector3(cx - hit.x, 0, cz - hit.z).normalize();
      expect(d.dot(want)).toBeGreaterThan(0.999999);
    }
  });

  it('G: ancora (la baza soclului) ajunge în punctul atins; 1 m de festival = s metri pe masă', () => {
    const pl = { pos: new THREE.Vector3(0.2, -0.7, -0.5), yaw: 0.8, k: 1.5 };
    const G = placementMatrix(pl, base);
    const p = new THREE.Vector3(base.ax, -base.lift, base.az).applyMatrix4(G);
    expect(p.distanceTo(pl.pos)).toBeLessThan(1e-9);
    const q = new THREE.Vector3(base.ax + 100, -base.lift, base.az).applyMatrix4(G);
    near(q.distanceTo(p), 100 * base.s0 * pl.k, 1e-9);
    // macheta stă pe masă: punctele de la sol (y = 0) sunt deasupra mesei cu grosimea soclului
    const top = new THREE.Vector3(base.ax, 0, base.az).applyMatrix4(G);
    near(top.y - pl.pos.y, base.lift * base.s0 * pl.k, 1e-12);
  });

  it('camera mutată în sistemul machetei e rigidă și vede exact aceeași imagine ca scena micșorată', () => {
    const pl = { pos: new THREE.Vector3(0, -0.4, -0.45), yaw: 0.3, k: 1 };
    const s = base.s0 * pl.k;
    const G = placementMatrix(pl, base), Ginv = G.clone().invert();
    // telefonul la 0,6 m de punctul atins, privind spre el
    const X = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), pl.pos, new THREE.Vector3(0, 1, 0)).setPosition(0, 0, 0);
    const M = modelCameraMatrix(Ginv, X, s);
    const sc = new THREE.Vector3(); M.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc);
    near(sc.x, 1, 1e-9); near(sc.y, 1, 1e-9); near(sc.z, 1, 1e-9);
    // distanța camerei față de ancoră, în metri de festival = distanța reală (≈ 0,6 m) / s
    const camPos = new THREE.Vector3().setFromMatrixPosition(M);
    near(camPos.distanceTo(new THREE.Vector3(base.ax, -base.lift, base.az)), pl.pos.length() / s, 1e-6);
    // aceeași proiecție: vederea reală a punctului G·p = s × vederea în metri de festival a lui p
    const P = new THREE.PerspectiveCamera(60, 0.5, 0.01, 100).projectionMatrix.clone();
    const Pm = setDepthRange(P.clone(), 0.02 / s, 60 / s);
    const Xinv = X.clone().invert(), Minv = M.clone().invert();
    for (const p of [new THREE.Vector3(base.ax, 0, base.az), new THREE.Vector3(base.ax + 200, 15, base.az - 120), new THREE.Vector3(base.ax - 300, 2, base.az + 250)]) {
      const real = p.clone().applyMatrix4(G).applyMatrix4(Xinv);
      const model = p.clone().applyMatrix4(Minv);
      expect(real.clone().multiplyScalar(1 / s).distanceTo(model)).toBeLessThan(1e-6 * model.length());
      const a = real.clone().applyMatrix4(P), b = model.clone().applyMatrix4(Pm);
      near(a.x, b.x, 1e-9); near(a.y, b.y, 1e-9);
      expect(b.z).toBeGreaterThan(-1); expect(b.z).toBeLessThan(1);
    }
  });

  it('adâncimea rescrisă: near → −1, far → +1 (NDC)', () => {
    const P = setDepthRange(new THREE.PerspectiveCamera(60, 1, 0.1, 1000).projectionMatrix.clone(), 20, 60000);
    near(new THREE.Vector3(0, 0, -20).applyMatrix4(P).z, -1, 1e-9);
    near(new THREE.Vector3(0, 0, -60000).applyMatrix4(P).z, 1, 1e-6);
  });

  it('doar suprafețele orientate în sus (masă), nu pereții', () => {
    expect(isUpwardSurface(new THREE.Matrix4().elements)).toBe(true);
    expect(isUpwardSurface(new THREE.Matrix4().makeRotationX(Math.PI / 2).elements)).toBe(false);
    expect(isUpwardSurface(new THREE.Matrix4().makeRotationZ(0.3).elements)).toBe(true);
  });
});

describe('gesturi', () => {
  it('ciupire: scara crește cu distanța dintre degete și se oprește la limite', () => {
    const s0 = twoFinger({ x: 100, y: 300 }, { x: 200, y: 300 });
    expect(pinchTwist(s0, twoFinger({ x: 50, y: 300 }, { x: 250, y: 300 }), 1, 0).k).toBeCloseTo(2, 9);
    expect(pinchTwist(s0, twoFinger({ x: 0, y: 300 }, { x: 1000, y: 300 }), 1, 0).k).toBe(SCALE_MAX);
    expect(pinchTwist(s0, twoFinger({ x: 149, y: 300 }, { x: 151, y: 300 }), 1, 0).k).toBe(SCALE_MIN);
  });

  it('răsucire: în sensul acelor de ceasornic pe ecran = rotație în același sens văzută de sus', () => {
    const s0 = twoFinger({ x: 100, y: 300 }, { x: 200, y: 300 });
    // al doilea deget coboară (y în jos): rotație în sensul acelor de ceasornic pe ecran
    const r = pinchTwist(s0, twoFinger({ x: 100, y: 300 }, { x: 100 + 100 * Math.cos(0.4), y: 300 + 100 * Math.sin(0.4) }), 1, 0.5);
    near(r.yaw, 0.1, 1e-9);
    near(r.k, 1, 1e-9);
    // fără salt la trecerea prin ±180°
    const a = { d: 100, a: Math.PI - 0.05 }, b = { d: 100, a: -Math.PI + 0.05 };
    near(pinchTwist(a, b, 1, 0).yaw, -0.1, 1e-9);
  });

  it('tragerea cu un deget: raza de sub deget atinge planul mesei', () => {
    const o = new THREE.Vector3(0, 0, 0);
    const p = rayToPlaneY(o, new THREE.Vector3(0, -0.4, -0.45).normalize(), -0.4)!;
    expect(p.distanceTo(new THREE.Vector3(0, -0.4, -0.45))).toBeLessThan(1e-9);
    expect(rayToPlaneY(o, new THREE.Vector3(0, 0.2, -1).normalize(), -0.4)).toBeNull();
    expect(rayToPlaneY(o, new THREE.Vector3(0, -1e-6, -1).normalize(), -0.4)).toBeNull();
  });
});
