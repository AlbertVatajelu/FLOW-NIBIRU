/**
 * Zonele (14): amprenta = dreptunghiul zonei din FLOW (unități) trecut prin afina completă → paralelogram în metri.
 * Stratul „Ocupare”: contur colorat după stare și un „perete de lumină” pe conturul zonei, a cărui ÎNĂLȚIME urmează
 * ocuparea (h = 2 m + 0,26 m × procent; 100% ≈ 28 m) și a cărui culoare e starea. Linia luminoasă de sus marchează nivelul.
 * Stratul „Hartă de căldură pe zone”: umplere după ocupare / capacitate.
 * În modul HARTĂ (vedere de sus) peretele se „culcă” într-o bandă luminoasă pe interiorul conturului, iar zona primește
 * o umplere translucidă: culoarea = starea, intensitatea crește cu ocuparea (MAP_STYLE.zoneFill).
 * Culorile de stare sunt însoțite mereu de text (etichete), nu sunt decor.
 */
import * as THREE from 'three';
import type { GeoData, M2, StatusLevel } from '../core/types';
import { flatPolygon, ribbon } from './geometry';
import { STYLE, MAP_STYLE } from '../rendering/style';

export interface ZoneVisual { id: string; fill: THREE.Mesh; fillMat: THREE.MeshBasicMaterial; edge: THREE.Mesh; edgeMat: THREE.MeshBasicMaterial; pick: THREE.Mesh; wall: THREE.Mesh; wallMat: THREE.ShaderMaterial }

/** înălțimea peretelui de lumină (m) pentru o ocupare în procente; funcție explicită, documentată în docs/INTEGRITATE.md */
export const WALL_HEIGHT = (pct: number) => 2 + 0.26 * Math.max(0, Math.min(130, pct));

// uFlat: 0 = perete vertical (3D), 1 = bandă culcată spre interiorul zonei (Hartă); aIn = direcția spre interior × lățimea benzii
const WALL_VERT = /* glsl */ `
attribute float aH; attribute float aS; attribute vec2 aIn;
uniform float uHeight; uniform float uFlat;
varying float vH; varying float vS;
void main() {
  vH = aH; vS = aS;
  vec3 p = position;
  p.y += aH * uHeight * (1.0 - uFlat);
  p.xz += aH * uFlat * aIn;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const WALL_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uSpeed; uniform float uHeight; uniform float uFlat;
varying float vH; varying float vS;
void main() {
  // clamp: interpolarea poate da vH puțin peste 1, iar pow(negativ) = NaN (iar bloom-ul îl întinde pe tot ecranul)
  float h = clamp(vH, 0.0, 1.0);
  float body = pow(1.0 - h, 1.7 + 0.8 * uFlat);
  // linii orizontale care urcă (aspect de hologramă); mai rapide la „Foarte aglomerat”. Pe hartă: banda e netedă.
  float lines = 0.72 + 0.28 * (1.0 - smoothstep(0.0, 0.35, abs(fract(h * uHeight / 1.6 - uTime * uSpeed) - 0.5)));
  lines = mix(lines, 1.0, uFlat);
  float top = smoothstep(0.9, 1.0, h) * 1.6 * (1.0 - uFlat);
  gl_FragColor = vec4(uColor, uOpacity * (body * lines + top));
}`;

/**
 * pereții verticali de pe conturul zonei (4 laturi), cu aH = 0 jos și 1 sus; `aIn` = vectorul (în xz) cu care vârful de sus
 * se mută spre interior când peretele se culcă pe hartă (îmbinare în colț, ca benzile laturilor să nu se suprapună)
 */
function wallGeometry(quad: M2[], base: number, band: number): THREE.BufferGeometry {
  const pos: number[] = [], h: number[] = [], sAttr: number[] = [], inw: number[] = [], idx: number[] = [];
  const n = quad.length;
  const cx = quad.reduce((s, p) => s + p[0], 0) / n, cn = quad.reduce((s, p) => s + p[1], 0) / n;
  // normala spre interior a laturii i (de la quad[i] la quad[i+1]), în coordonatele (E, N)
  const normal = (i: number): M2 => {
    const a = quad[i], b = quad[(i + 1) % n];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if (nx * (cx - (a[0] + b[0]) / 2) + ny * (cn - (a[1] + b[1]) / 2) < 0) { nx = -nx; ny = -ny; }
    return [nx, ny];
  };
  // vectorul de îmbinare în colțul i (între latura i − 1 și latura i), limitat la colțurile foarte ascuțite
  const miter = (i: number): [number, number] => {
    const n1 = normal((i + n - 1) % n), n2 = normal(i);
    const k = Math.min(3, 1 / Math.max(0.2, 1 + n1[0] * n2[0] + n1[1] * n2[1]));
    return [(n1[0] + n2[0]) * k * band, -(n1[1] + n2[1]) * k * band]; // (E, N) → (x, z = −N)
  };
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const a = quad[i], b = quad[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const v = pos.length / 3;
    const ma = miter(i), mb = miter((i + 1) % n);
    pos.push(a[0], base, -a[1], b[0], base, -b[1], b[0], base, -b[1], a[0], base, -a[1]);
    h.push(0, 0, 1, 1); sAttr.push(acc, acc + len, acc + len, acc);
    inw.push(...ma, ...mb, ...mb, ...ma);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    acc += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(h, 1));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(sAttr, 1));
  g.setAttribute('aIn', new THREE.Float32BufferAttribute(inw, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 40; // peretele crește în shader
  return g;
}

export class ZoneLayer {
  readonly group = new THREE.Group();
  readonly pickGroup = new THREE.Group();
  readonly zones: ZoneVisual[] = [];
  private disp: { dispose(): void }[] = [];
  private colors = STYLE.status.map((c) => new THREE.Color(c));
  private tmp = new THREE.Color();

  constructor(geo: GeoData) {
    this.group.name = 'zones';
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    this.disp.push(pickMat);
    for (const z of geo.zones) {
      const fg = flatPolygon(z.quad, 0.55)!;
      const fillMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      const fill = new THREE.Mesh(fg, fillMat); fill.renderOrder = 2;
      const loop: M2[] = [...z.quad, z.quad[0]];
      const eg = ribbon(loop, 1.4, 0.62)!;
      const edgeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
      const edge = new THREE.Mesh(eg, edgeMat); edge.renderOrder = 3;
      const pg = flatPolygon(z.quad, 0.6)!;
      const pick = new THREE.Mesh(pg, pickMat); pick.userData.zoneId = z.id;
      // lățimea benzii de pe hartă: proporțională cu mărimea zonei, între minWidth și maxWidth (m)
      const G = MAP_STYLE.zoneGlow;
      const area = Math.abs(z.quad.reduce((s, p, k) => { const q = z.quad[(k + 1) % z.quad.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
      const wg = wallGeometry(z.quad, 0.62, Math.min(G.maxWidth, Math.max(G.minWidth, 0.06 * Math.sqrt(area))));
      const wallMat = new THREE.ShaderMaterial({
        vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color('#ffffff') }, uOpacity: { value: 0.2 }, uTime: { value: 0 }, uSpeed: { value: 0.25 }, uHeight: { value: 2 }, uFlat: { value: 0 } },
      });
      const wall = new THREE.Mesh(wg, wallMat); wall.name = 'zone-wall'; wall.renderOrder = 4;
      this.group.add(fill, edge, wall); this.pickGroup.add(pick);
      this.zones.push({ id: z.id, fill, fillMat, edge, edgeMat, pick, wall, wallMat });
      this.disp.push(fg, fillMat, eg, edgeMat, pg, wg, wallMat);
    }
    this.group.add(this.pickGroup);
  }

  private mapPhase = false;
  /**
   * Pe hartă (k ≥ 0,5, randare directă) umplerea și conturul folosesc culorile stării exact ca în legendă, fără tone
   * mapping (expunerea mărită a hărții le-ar albi). Se schimbă doar la trecerea pragului (shaderul se compilează o dată).
   * Tot pe hartă, zona se desenează ca un strat peste tot ce e în ea (copaci, standuri): de sus, conturul și culoarea
   * nu mai sunt întrerupte de coroanele copacilor.
   */
  setMapLook(k: number) {
    const on = k >= 0.5;
    if (on === this.mapPhase) return;
    this.mapPhase = on;
    for (const z of this.zones) {
      for (const m of [z.fillMat, z.edgeMat]) { m.toneMapped = !on; m.needsUpdate = true; }
      for (const m of [z.fillMat, z.edgeMat, z.wallMat]) m.depthTest = !on;
    }
  }

  /**
   * Actualizează aspectul: `pct` = ocuparea vizuală (%) pe zonă, `level` = starea pasului NUMERIC (autoritar).
   * `diff` (opțional) = B − A în puncte procentuale, pentru suprapunerea de diferență.
   * `mapK` (opțional) = aspectul de hartă, 0 → 3D, 1 → Hartă (perete culcat în bandă + umplere după stare și ocupare).
   */
  update(o: { pct: number[]; level: StatusLevel[]; selected: string | null; showEdges: boolean; heat: boolean; heatOpacity: number; diff: number[] | null; alertZones: Set<string>; time: number; reducedMotion?: boolean; mapK?: number }) {
    const mk = o.mapK ?? 0;
    // de la jumătatea tranziției scena se randează direct pe ecran: shaderul peretelui nu are conversie de culoare,
    // așa că îi dăm culoarea deja în sRGB (altfel banda ar ieși mai întunecată decât culoarea stării)
    const direct = mk >= 0.5;
    const F = MAP_STYLE.zoneFill;
    this.zones.forEach((z, i) => {
      const sel = z.id === o.selected;
      const lvl = o.level[i];
      // contur: culoarea stării; zona selectată e albă și mai groasă. Pe hartă conturul e mai net (opacitate mai mare).
      z.edge.visible = o.showEdges || sel || o.diff !== null;
      if (o.diff) {
        const d = o.diff[i];
        this.tmp.set(Math.abs(d) < 0.5 ? STYLE.diff.same : d < 0 ? STYLE.diff.less : STYLE.diff.more);
        z.edgeMat.color.copy(this.tmp); z.edgeMat.opacity = 0.9;
      } else {
        z.edgeMat.color.copy(sel ? this.tmp.set('#ffffff') : this.colors[lvl]);
        const op = 0.55 + 0.25 * lvl;
        z.edgeMat.opacity = sel ? 1 : op + (0.95 - op) * mk;
      }
      // umplerea: hartă de căldură pe zone sau diferența B − A
      if (o.diff) {
        const d = o.diff[i];
        z.fillMat.color.set(Math.abs(d) < 0.5 ? STYLE.diff.same : d < 0 ? STYLE.diff.less : STYLE.diff.more);
        z.fillMat.opacity = Math.min(0.75, 0.08 + Math.abs(d) / 40) * o.heatOpacity * 1.4;
      } else if (o.heat) {
        z.fillMat.color.copy(this.colors[lvl]);
        // intensitatea crește cu ocuparea (exponent 1,3): zonele libere rămân discrete, cele pline ies în evidență
        z.fillMat.opacity = o.heatOpacity * Math.min(0.85, 0.06 + 0.72 * Math.pow(Math.max(0, o.pct[i]) / 100, 1.3));
      } else if (mk > 0 && o.showEdges) {
        // pe hartă: culoarea = starea pasului numeric, opacitatea crește cu ocuparea vizuală (același strat „Ocupare”)
        const p = Math.max(0, Math.min(130, o.pct[i])) / 100;
        z.fillMat.color.copy(this.colors[lvl]);
        if (sel) z.fillMat.color.lerp(this.tmp.set('#ffffff'), 1 - mk);
        z.fillMat.opacity = Math.max(sel ? 0.08 : 0, mk * (Math.min(F.max, F.base + F.perPct * p) + (sel ? 0.05 : 0)));
      } else {
        z.fillMat.opacity = sel ? 0.08 : 0;
        z.fillMat.color.set('#ffffff');
      }
      // alertă FLOW activă: puls discret albastru FLOW pe contur (separat de culorile de stare)
      if (o.alertZones.has(z.id) && !o.diff) {
        const k = 0.5 + 0.5 * Math.sin(o.time * 3.2);
        z.edgeMat.color.lerp(this.tmp.set(STYLE.flow), 0.35 + 0.35 * k);
      }
      z.fill.visible = z.fillMat.opacity > 0.001;
      // peretele de lumină: înălțimea = ocuparea vizuală, culoarea = starea pasului numeric (însoțită de etichetă);
      // pe hartă se culcă într-o bandă pe interiorul conturului (de sus, un perete vertical s-ar vedea doar ca o linie)
      z.wall.visible = o.showEdges && !o.diff;
      if (z.wall.visible) {
        const u = z.wallMat.uniforms;
        u.uHeight.value = WALL_HEIGHT(o.pct[i]);
        u.uColor.value.copy(sel ? this.tmp.set('#ffffff') : this.colors[lvl]);
        if (direct) u.uColor.value.convertLinearToSRGB();
        const op = sel ? 0.42 : 0.16 + 0.07 * lvl, opMap = MAP_STYLE.zoneGlow.opacity * (sel ? 1.3 : 1);
        u.uOpacity.value = op + (opMap - op) * mk;
        u.uFlat.value = mk;
        u.uTime.value = o.reducedMotion ? 0 : o.time;
        u.uSpeed.value = lvl === 2 ? 0.7 : 0.22;
      }
    });
  }

  dispose() { for (const d of this.disp) d.dispose(); this.group.removeFromParent(); }
}
