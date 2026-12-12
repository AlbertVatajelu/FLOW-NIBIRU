// Grila de hexagoane a incintei (09 §3).
import { OUTLINE } from '../../shared/mapReal';
import type { Pt } from '../../shared/paths';

// Testul par–impar cu o rază orizontală spre dreapta; poligonul nu trebuie închis explicit.
export function inside(poly: Pt[], x: number, y: number): boolean {
  let res = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) res = !res;
  }
  return res;
}

export const HEX_R = 8; // ~4 m, de la centru la vârf
export const HEX_STEP = Math.sqrt(3) * HEX_R; // între centrele a doi vecini
const DX = HEX_STEP;
const DY = 1.5 * HEX_R;
const X0 = 740;
const Y0 = 175;

// Centrele hexagoanelor din conturul real al incintei, pe rânduri (vârful în sus; rândurile impare deplasate la dreapta).
export const HEXES: Pt[] = [];
const INDEX = new Map<string, number>(); // „i,j” → poziția în listă
for (let j = 0; Y0 + j * DY < 1205; j++) {
  for (let i = 0; X0 + i * DX < 1890; i++) {
    const x = X0 + (i + (j % 2) / 2) * DX;
    const y = Y0 + DY * j;
    if (!inside(OUTLINE, x, y)) continue;
    INDEX.set(`${i},${j}`, HEXES.length);
    HEXES.push([x, y]);
  }
}

// Indexul hexagonului în care cade un punct (rotunjire pe celulă dreptunghiulară; destul pentru desen), sau −1.
export function hexAt(x: number, y: number): number {
  const j = Math.round((y - Y0) / DY);
  const i = Math.round((x - X0) / DX - (j % 2) / 2);
  return INDEX.get(`${i},${j}`) ?? -1;
}

// Conturul SVG al unui hexagon cu vârful în sus, puțin mai mic decât celula, ca să se vadă grila.
export function hexPath([x, y]: Pt, r = HEX_R - 0.9): string {
  const w = (Math.sqrt(3) / 2) * r;
  const h = r / 2;
  const pts = [[x, y - r], [x + w, y - h], [x + w, y + h], [x, y + r], [x - w, y + h], [x - w, y - h]];
  return `M${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}Z`;
}
