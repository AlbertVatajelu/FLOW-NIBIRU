/**
 * Planșa-marker AR: o foaie A4 așezată orizontal, cu 4 markere ArUco (dicționarul ARUCO_MIP_36h12) în colțuri.
 * Cu patru markere, urmărirea continuă și când unul e acoperit de mână. Centrul foii e liber: acolo se tipărește
 * conturul festivalului, la aceeași scară și orientare la care apare modelul 3D (verificare vizuală a alinierii).
 *
 * Coordonatele planșei sunt în milimetri: x spre dreapta, y în jos pe pagină, z în hârtie (sus = −z).
 * Generatorul `scripts/make-markers.mjs` folosește aceleași valori; testul `tests/ar.test.ts` verifică potrivirea.
 */
import type { GeoData } from '../core/types';
import { ALIGNMENT } from '../map/coordinates';
import type { V2 } from './pose';

export const BOARD = {
  dictionary: 'ARUCO_MIP_36h12',
  /** A4 orizontal, mm */
  page: { w: 297, h: 210 },
  /** latura pătratului negru al markerului (mm); 8 celule (6 de date + chenarul negru), zona albă de liniște = 1 celulă */
  markerMm: 48,
  cells: 8,
  /** ID-urile și centrele markerelor (mm): stânga-sus, dreapta-sus, dreapta-jos, stânga-jos */
  markers: [
    { id: 11, c: [36, 36] as V2 },
    { id: 22, c: [261, 36] as V2 },
    { id: 33, c: [261, 174] as V2 },
    { id: 44, c: [36, 174] as V2 },
  ],
  /** scara modelului la 100%: milimetri pe hârtie pentru un metru din festival (incinta ≈ 152 × 133 mm) */
  modelMmPerM: 0.26,
} as const;

export const BOARD_CENTER: V2 = [BOARD.page.w / 2, BOARD.page.h / 2];
export const MARKER_IDS: readonly number[] = BOARD.markers.map((m) => m.id);

/** colțurile pătratului negru, în ordinea detectorului: stânga-sus, dreapta-sus, dreapta-jos, stânga-jos */
export function markerCornersMm(id: number): V2[] | null {
  const m = BOARD.markers.find((x) => x.id === id);
  if (!m) return null;
  const h = BOARD.markerMm / 2, [x, y] = m.c;
  return [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]];
}

/**
 * Orientarea modelului pe foaie: axa u a hărții FLOW (spre dreapta pe harta oficială) pe latura lungă a foii, nordul
 * aproximativ în sus. φ₀ = atan2(−d, a) rotește lumea (X = est, Z = −nord) astfel încât direcția u să fie +x.
 */
export const BOARD_PHI0 = Math.atan2(-ALIGNMENT.d, ALIGNMENT.a);

const rot = (phi: number, X: number, Z: number): V2 => [X * Math.cos(phi) + Z * Math.sin(phi), -X * Math.sin(phi) + Z * Math.cos(phi)];

/**
 * Ancora modelului: centrul dreptunghiului care încadrează incinta (în orientarea foii), exprimat în lume (X, Z).
 * Rotația utilizatorului se face în jurul acestui punct.
 */
export function boardAnchor(geo: Pick<GeoData, 'outline'>): { X: number; Z: number } {
  const pts = geo.outline.pts.map(([E, N]) => rot(BOARD_PHI0, E, -N));
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const ax = (Math.min(...xs) + Math.max(...xs)) / 2, az = (Math.min(...zs) + Math.max(...zs)) / 2;
  // inversa rotației φ₀
  const [X, Z] = rot(-BOARD_PHI0, ax, az);
  return { X, Z };
}

export interface BoardPlacement {
  /** mm pe hârtie pentru un metru din model (scara de bază × scara utilizatorului) */
  mmPerM: number;
  /** rotația utilizatorului în jurul verticalei (radiani), peste φ₀ */
  theta: number;
  /** ridicarea modelului deasupra foii (mm) */
  liftMm: number;
  anchor: { X: number; Z: number };
}

/**
 * Lume (metri) → planșă, în „metri de planșă” (1 unitate = mmPerM mm pe hârtie); transformare rigidă, 4×4 pe rânduri.
 * x_b = 148,5/s + R(φ)·(X − X_a, Z − Z_a), y_b = 105/s + …, z_b = −(Y + lift/s).
 */
export function worldToBoard(p: BoardPlacement): number[] {
  const s = p.mmPerM, phi = BOARD_PHI0 + p.theta, c = Math.cos(phi), sn = Math.sin(phi);
  const [ax, az] = rot(phi, p.anchor.X, p.anchor.Z);
  return [
    c, 0, sn, BOARD_CENTER[0] / s - ax,
    -sn, 0, c, BOARD_CENTER[1] / s - az,
    0, -1, 0, -p.liftMm / s,
    0, 0, 0, 1,
  ];
}

/** un punct din lume pe foaie (mm), pentru verificări și pentru conturul tipărit */
export function worldToPaperMm(p: BoardPlacement, X: number, Y: number, Z: number): [number, number, number] {
  const M = worldToBoard(p), s = p.mmPerM;
  return [
    s * (M[0] * X + M[1] * Y + M[2] * Z + M[3]),
    s * (M[4] * X + M[5] * Y + M[6] * Z + M[7]),
    s * (M[8] * X + M[9] * Y + M[10] * Z + M[11]),
  ];
}
