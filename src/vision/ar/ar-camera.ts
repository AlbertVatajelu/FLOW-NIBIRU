/**
 * Camera Three.js a modului AR, din poziția planșei (funcții pure, testate în tests/ar.test.ts).
 *   vedere = F · [R | t/s] · (lume → planșă)       F = diag(1, −1, −1): din convenția OpenCV în cea OpenGL
 *   proiecție = intrinsecii imaginii procesate, mapate pe ecran ca la `object-fit: cover`.
 * Spațiul vederii rămâne în metri de model (1 unitate = s mm pe foaie), deci mărimile din shadere nu se schimbă.
 */
import * as THREE from 'three';
import type { Intrinsics, Pose } from './pose';
import { worldToBoard, type BoardPlacement } from './marker-board';

export function viewMatrix(pose: Pose, pl: BoardPlacement, out = new THREE.Matrix4()): THREE.Matrix4 {
  const s = pl.mmPerM, B = worldToBoard(pl), R = pose.R, t = pose.t;
  const RT = new THREE.Matrix4().set(R[0], R[1], R[2], t[0] / s, R[3], R[4], R[5], t[1] / s, R[6], R[7], R[8], t[2] / s, 0, 0, 0, 1);
  const Bm = new THREE.Matrix4().set(B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], B[8], B[9], B[10], B[11], 0, 0, 0, 1);
  return out.makeScale(1, -1, -1).multiply(RT).multiply(Bm);
}

/** intrinsecii pe ecran: imaginea (iw × ih) e scalată „cover” în ecran (sw × sh) și centrată */
export function screenIntrinsics(K: Intrinsics, iw: number, ih: number, sw: number, sh: number): Intrinsics {
  const k = Math.max(sw / iw, sh / ih), ox = (sw - k * iw) / 2, oy = (sh - k * ih) / 2;
  return { fx: K.fx * k, fy: K.fy * k, cx: K.cx * k + ox, cy: K.cy * k + oy };
}

export function projectionMatrix(Ks: Intrinsics, sw: number, sh: number, near = 0.5, far = 30000, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.set(
    (2 * Ks.fx) / sw, 0, 1 - (2 * Ks.cx) / sw, 0,
    0, (2 * Ks.fy) / sh, (2 * Ks.cy) / sh - 1, 0,
    0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
    0, 0, -1, 0);
}

/** aplică poziția pe o cameră Three.js (matricea lumii = inversa vederii) */
export function applyARCamera(cam: THREE.PerspectiveCamera, pose: Pose, pl: BoardPlacement, K: Intrinsics, iw: number, ih: number, sw: number, sh: number) {
  const V = viewMatrix(pose, pl);
  cam.matrixAutoUpdate = false;
  cam.matrix.copy(V).invert();
  cam.matrix.decompose(cam.position, cam.quaternion, cam.scale);
  cam.matrixWorldNeedsUpdate = true;
  cam.updateMatrixWorld(true);
  const Ks = screenIntrinsics(K, iw, ih, sw, sh);
  projectionMatrix(Ks, sw, sh, 0.5, 30000, cam.projectionMatrix);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.fov = (2 * Math.atan(sh / (2 * Ks.fy)) * 180) / Math.PI;
  cam.aspect = sw / sh;
}
