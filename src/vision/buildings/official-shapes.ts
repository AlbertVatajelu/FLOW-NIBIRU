/**
 * Formele dreptunghiulare de pe harta oficială NIBIRU 2026 (rânduri de standuri, pavilioane, corturi), în 3D.
 * Amprenta (colțuri, în metri) e MĂSURATĂ automat pe hartă (scripts/extract-official-shapes.browser.ts → build-data);
 * înălțimile sunt ESTIMĂRI VIZUALE, pe clasa de culoare a formei (docs/INALTIMI-ESTIMATE.md). Paleta e cea de noapte:
 * acoperiș închis, pereți închiși, contur de neon pe muchia de sus (prinde bloom-ul).
 */
import * as THREE from 'three';
import type { M2, OfficialShape } from '../core/types';
import { extrudePolygon, flatPolygon, merge } from '../map/geometry';

export type ShapeClass = 'stand' | 'pavilion' | 'cladire' | 'chiosc';

/** Clasa după culoarea medie de pe hartă: roz pal = stand/cort, magenta = pavilion, mov închis = clădire. */
export function classifyShape(s: Pick<OfficialShape, 'color' | 'areaM2'>): ShapeClass {
  if (s.areaM2 < 30) return 'chiosc';
  const r = parseInt(s.color.slice(1, 3), 16), g = parseInt(s.color.slice(3, 5), 16), b = parseInt(s.color.slice(5, 7), 16);
  const mx = Math.max(r, g, b), v = mx / 255, sat = mx ? (mx - Math.min(r, g, b)) / mx : 0;
  if (v <= 0.6) return 'cladire';
  return sat < 0.42 ? 'stand' : 'pavilion';
}

/** ÎNĂLȚIMI ESTIMATE (m) pe clasă — ipoteze vizuale, nu măsurători */
export const SHAPE_HEIGHT_M: Record<ShapeClass, number> = { chiosc: 2.6, stand: 3.2, pavilion: 4.2, cladire: 5.5 };
/** Cota acoperișului unei forme (bază + înălțimea ESTIMATĂ a clasei; +1,2 m peste 900 m²). O folosesc și standurile (shops.ts). */
export function shapeTop(s: Pick<OfficialShape, 'color' | 'areaM2'>, base: number): number {
  return base + SHAPE_HEIGHT_M[classifyShape(s)] + (s.areaM2 > 900 ? 1.2 : 0);
}
/** Paleta de noapte pe clasă */
export const SHAPE_STYLE: Record<ShapeClass, { roof: string; side: string; edge: string }> = {
  chiosc: { roof: '#3b2a45', side: '#231a2b', edge: '#ffc2e2' },
  stand: { roof: '#432c4c', side: '#271b2e', edge: '#ffa0d1' },
  pavilion: { roof: '#48203f', side: '#2a1326', edge: '#ff5fb8' },
  cladire: { roof: '#2f1f40', side: '#1c1428', edge: '#c1a5fc' },
};

export function buildOfficialShapes(shapes: OfficialShape[], base: number, opts: { shadows: boolean }): { group: THREE.Group; solids: M2[][]; dispose(): void } {
  const group = new THREE.Group(); group.name = 'official-shapes';
  const disp: { dispose(): void }[] = [];
  const byClass = new Map<ShapeClass, OfficialShape[]>();
  for (const s of shapes) { const k = classifyShape(s); if (!byClass.has(k)) byClass.set(k, []); byClass.get(k)!.push(s); }
  const edgePos: number[] = [];
  for (const [k, list] of byClass) {
    const st = SHAPE_STYLE[k];
    const top = (s: OfficialShape) => shapeTop(s, base);
    const sides = merge(list.map((s) => extrudePolygon(s.quad, top(s) - base, base)));
    const roofs = merge(list.map((s) => flatPolygon(s.quad, top(s) + 0.03)));
    const sideM = new THREE.MeshStandardMaterial({ color: st.side, roughness: 0.85, metalness: 0.05, emissive: new THREE.Color(st.edge), emissiveIntensity: 0.05 });
    const roofM = new THREE.MeshStandardMaterial({ color: st.roof, roughness: 0.7, metalness: 0.05, emissive: new THREE.Color(st.edge), emissiveIntensity: 0.12 });
    for (const [g, m, n] of [[sides, sideM, 'sides'], [roofs, roofM, 'roofs']] as const) {
      if (!g) continue;
      const mesh = new THREE.Mesh(g, m); mesh.name = `official:${k}:${n}`; mesh.castShadow = opts.shadows; mesh.receiveShadow = opts.shadows;
      group.add(mesh); disp.push(g, m);
    }
    // contur de neon pe muchia de sus (culoarea clasei)
    for (const s of list) {
      const y = top(s) + 0.06;
      for (let i = 0; i < s.quad.length; i++) {
        const a = s.quad[i], b = s.quad[(i + 1) % s.quad.length];
        edgePos.push(a[0], y, -a[1], b[0], y, -b[1]);
      }
    }
    if (edgePos.length) {
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(edgePos.splice(0), 3));
      const em = new THREE.LineBasicMaterial({ color: st.edge, transparent: true, opacity: 0.85 });
      const lines = new THREE.LineSegments(eg, em); lines.name = `official:${k}:edges`; group.add(lines); disp.push(eg, em);
    }
  }
  return { group, solids: shapes.map((s) => s.quad), dispose() { for (const d of disp) d.dispose(); group.removeFromParent(); } };
}
