/**
 * Sistemele de coordonate (detaliu în docs/COORDONATE.md):
 *  1. unități hartă FLOW (u, v): pânza 2000 × 1050, u spre dreapta, v în jos;
 *  2. metri locali (E, N) față de originea 43.9643 N, 28.6431 E: E spre est, N spre nord;
 *  3. lume Three.js: X = E, Y = înălțime, Z = −N.
 * Unități → metri: afina COMPLETĂ cu 6 coeficienți din aliniere.json (nu scară + rotație).
 * lon/lat → metri: proiecția echirectangulară din 09-harta §1.3 pasul 1.
 * Fiecare sursă trece o singură dată printr-o singură conversie (vezi build-data.mjs).
 */
import type { M2 } from '../core/types';

/** Copiat din sources/kit-date/aliniere.json (verificat în tests/coordinates.test.ts). */
export const ALIGNMENT = {
  origin: [43.9643, 28.6431] as const, // [lat, lon]
  a: 0.47069564879320913,
  b: -0.1930323432789424,
  c: -476.66734764164295,
  d: -0.16631357649528114,
  e: -0.46954517174991034,
  f: 520.1078625044923,
};

const R = 6371008.8;
const K = Math.PI / 180;
const [LAT0, LON0] = ALIGNMENT.origin;
const COS0 = Math.cos(LAT0 * K);

export function unitsToMeters(u: number, v: number, A = ALIGNMENT): M2 {
  return [A.a * u + A.b * v + A.c, A.d * u + A.e * v + A.f];
}

export function metersToUnits(E: number, N: number, A = ALIGNMENT): [number, number] {
  const det = A.a * A.e - A.b * A.d;
  const x = E - A.c, y = N - A.f;
  return [(A.e * x - A.b * y) / det, (-A.d * x + A.a * y) / det];
}

export function lonLatToMeters(lon: number, lat: number): M2 {
  return [(lon - LON0) * K * R * COS0, (lat - LAT0) * K * R];
}

export function metersToLonLat(E: number, N: number): [number, number] {
  return [LON0 + E / (K * R * COS0), LAT0 + N / (K * R)];
}

/** metri locali → lume Three.js */
export function toWorld(p: M2, h = 0): [number, number, number] {
  return [p[0], h, -p[1]];
}

/** Rezumatul afinei (doar pentru afișare/verificare; NU se folosește pentru conversie). */
export function affineSummary(A = ALIGNMENT) {
  const det = A.a * A.e - A.b * A.d;
  return {
    det,
    scale: Math.sqrt(Math.abs(det)),
    scaleU: Math.hypot(A.a, A.d),
    scaleV: Math.hypot(A.b, A.e),
    rotationUDeg: (Math.atan2(A.d, A.a) * 180) / Math.PI,
    shearDeg: 90 - (Math.acos((A.a * A.b + A.d * A.e) / (Math.hypot(A.a, A.d) * Math.hypot(A.b, A.e))) * 180) / Math.PI,
  };
}

/** colțurile unei facilități (dreptunghi rotit, în metri) — 09-harta §1.5 */
export function facilityCorners(at: M2, w: number, d: number, angleDeg: number): M2[] {
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as const).map(([u, v]) => [at[0] + u * c - v * s, at[1] + u * s + v * c] as M2);
}

export function pointInPolygon(p: M2, poly: M2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(poly: M2[]): M2 {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}

export function polygonArea(poly: M2[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(s) / 2;
}
