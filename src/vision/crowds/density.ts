/**
 * Harta de căldură SPAȚIALĂ — interpolare ILUSTRATIVĂ. Modelul are doar valori pe zone (nu distribuție spațială),
 * așa că densitatea dintr-un punct x se estimează ca o sumă de nuclee gaussiene centrate în zone:
 *   ρ(x) = Σ_z  ocupare_z · exp(−|x − c_z|² / (2 σ_z²)) / (2π σ_z²),   σ_z = √(m²_z) / 2,5
 * (persoane/m², masă conservată pe fiecare zonă). Rezultatul nu are precizie sub nivelul zonei și e etichetat ca atare.
 * Culoarea: rampă neutră (nu culorile de stare), de la 0 la 1,5 persoane/m² (densitate brută pe suprafața zonei).
 * Scara e aleasă după capacitățile din kit: 0,35–1,4 persoane/m² brut la 100% (scena și arena 1,4; celelalte 0,7).
 */
import * as THREE from 'three';
import type { GeoData, M2 } from '../core/types';
import { STYLE } from '../rendering/style';

export const SPATIAL_SIGMA = (m2: number) => Math.sqrt(m2) / 2.5;
export const SPATIAL_MAX_DENSITY = 1.5;

export function spatialDensity(p: M2, centers: M2[], occ: number[], sigmas: number[]): number {
  let s = 0;
  for (let z = 0; z < centers.length; z++) {
    const dx = p[0] - centers[z][0], dy = p[1] - centers[z][1], sg = sigmas[z];
    s += (occ[z] * Math.exp(-(dx * dx + dy * dy) / (2 * sg * sg))) / (2 * Math.PI * sg * sg);
  }
  return s;
}

export class SpatialHeatmap {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private mat: THREE.MeshBasicMaterial;
  private geo3: THREE.PlaneGeometry;
  private bounds: { minE: number; maxE: number; minN: number; maxN: number };
  private centers: M2[]; private sigmas: number[];
  private lastKey = ''; private lastT = 0;
  private ramp: [number, number, number][];
  private img: ImageData;
  private mask: Uint8Array;
  private N = 160;

  constructor(geo: GeoData, parent: THREE.Object3D) {
    const pts = geo.outline.pts;
    const minE = Math.min(...pts.map((p) => p[0])) - 20, maxE = Math.max(...pts.map((p) => p[0])) + 20;
    const minN = Math.min(...pts.map((p) => p[1])) - 20, maxN = Math.max(...pts.map((p) => p[1])) + 20;
    this.bounds = { minE, maxE, minN, maxN };
    this.canvas.width = this.canvas.height = this.N;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(this.N, this.N);
    this.centers = geo.zones.map((z) => z.center);
    this.sigmas = geo.zones.map((z) => SPATIAL_SIGMA(z.m2));
    this.ramp = STYLE.spatialRamp.map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)] as [number, number, number]);
    // masca: doar în incintă
    const mc = document.createElement('canvas'); mc.width = mc.height = this.N;
    const g = mc.getContext('2d')!;
    g.beginPath();
    pts.forEach((p, i) => { const x = ((p[0] - minE) / (maxE - minE)) * this.N, y = ((maxN - p[1]) / (maxN - minN)) * this.N; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.closePath(); g.fillStyle = '#fff'; g.fill();
    const md = g.getImageData(0, 0, this.N, this.N).data;
    this.mask = new Uint8Array(this.N * this.N); for (let i = 0; i < this.mask.length; i++) this.mask[i] = md[i * 4 + 3];
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, opacity: 0.6 });
    this.geo3 = new THREE.PlaneGeometry(maxE - minE, maxN - minN); this.geo3.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(this.geo3, this.mat);
    this.mesh.position.set((minE + maxE) / 2, 0.75, -(minN + maxN) / 2);
    this.mesh.renderOrder = 2; this.mesh.visible = false; this.mesh.name = 'spatial-heatmap';
    parent.add(this.mesh);
  }

  update(occ: number[], _caps: number[], show: boolean, opacity: number) {
    this.mesh.visible = show;
    if (!show) return;
    this.mat.opacity = Math.min(1, opacity * 1.2);
    const now = performance.now();
    const key = occ.map((v) => Math.round(v / 20)).join(',');
    if (key === this.lastKey || now - this.lastT < 90) return;
    this.lastKey = key; this.lastT = now;
    const { minE, maxE, minN, maxN } = this.bounds, N = this.N, d = this.img.data, R = this.ramp;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (!this.mask[k]) { d[k * 4 + 3] = 0; continue; }
      const p: M2 = [minE + ((i + 0.5) / N) * (maxE - minE), maxN - ((j + 0.5) / N) * (maxN - minN)];
      const v = Math.min(1, spatialDensity(p, this.centers, occ, this.sigmas) / SPATIAL_MAX_DENSITY);
      const x = v * (R.length - 1), a = Math.floor(x), b = Math.min(R.length - 1, a + 1), t = x - a;
      d[k * 4] = R[a][0] + (R[b][0] - R[a][0]) * t;
      d[k * 4 + 1] = R[a][1] + (R[b][1] - R[a][1]) * t;
      d[k * 4 + 2] = R[a][2] + (R[b][2] - R[a][2]) * t;
      d[k * 4 + 3] = v < 0.01 ? 0 : 255 * Math.min(1, 0.22 + v * 1.1) * (this.mask[k] / 255);
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }

  dispose() { this.tex.dispose(); this.mat.dispose(); this.geo3.dispose(); this.mesh.removeFromParent(); }
}
