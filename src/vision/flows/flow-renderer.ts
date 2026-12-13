/**
 * Fluxurile de mișcare (RES011, OD pe pas) și recomandările FLOW.
 *  - Mișcare: perechile origine → destinație ale pasului (fără OUTSIDE, fără aceeași zonă); se desenează cele mai
 *    mari K fluxuri. Lățimea benzii: w = 0,8 m + 0,22 m × √(persoane în pas) — funcție explicită, documentată.
 *    Pulsurile merg de la origine la destinație; frecvența e fixă (lizibilă), viteza nu codifică date.
 *  - Recomandări (doar B): inel albastru FLOW pe zonele cu alertă publică (din replay) și un far a cărui înălțime
 *    crește cu numărul celor care au urmat recomandarea în pas (din cubul deciziilor). Destinația exactă a
 *    redirecționărilor nu e exportată, deci NU desenăm trasee de recomandare.
 */
import * as THREE from 'three';
import type { GeoData, M2, MobilityRun } from '../core/types';
import { ribbon } from '../map/geometry';
import { STYLE } from '../rendering/style';
import { buildRoutes, offsetPolyline, type RouteTable } from './routes';

export const FLOW_WIDTH = (persons: number) => 0.8 + 0.22 * Math.sqrt(Math.max(0, persons));
export const MAX_FLOWS = 18;
export const MIN_FLOW_PERSONS = 15;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform float uLen; uniform float uTail;
varying vec2 vUv;
void main() {
  float s = vUv.x;                       // metri de-a lungul traseului
  float edge = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
  float pulse = fract((s - uTime * 22.0) / 26.0); // un puls la 26 m, 22 m/s (vizual)
  float head = smoothstep(0.0, 0.08, pulse) * (1.0 - smoothstep(0.08, 0.55, pulse));
  // capetele se sting: pornirea în 14 m, sosirea înainte de centrul zonei-destinație (evită pata de suprapunere)
  float fadeEnds = smoothstep(0.0, 14.0, s) * (1.0 - smoothstep(uLen - uTail, uLen - uTail * 0.35, s));
  float a = uOpacity * edge * fadeEnds * (0.22 + 0.55 * head);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * (0.75 + 0.3 * head), a);
}`;

export interface FlowUpdate {
  /** `time`: timpul mișcării conduse de simulare (Timeline.motionTime, s); pe pauză pulsurile și inelele stau pe loc */
  mobility: MobilityRun | null; step: number; phase: number; time: number; show: boolean; showRec: boolean;
  alertZones: Set<string>; replayAlerts: { step: number; untilStep: number; zoneId: string }[]; reducedMotion: boolean; order: number[];
}

export class FlowLayer {
  readonly group = new THREE.Group();
  readonly recGroup = new THREE.Group();
  private routes: RouteTable;
  private key = '';
  private meshes: THREE.Mesh[] = [];
  private mats: THREE.ShaderMaterial[] = [];
  private ringGeo = new THREE.RingGeometry(0.965, 1, 128);
  private beaconGeo = new THREE.CylinderGeometry(0.9, 0.9, 1, 16, 1, true);
  private ringMat = new THREE.MeshBasicMaterial({ color: STYLE.flow, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
  private beaconMat = new THREE.MeshBasicMaterial({ color: STYLE.flow, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  private rings: THREE.Mesh[] = []; private beacons: THREE.Mesh[] = [];
  /** ultimul set desenat (pentru teste și legendă) */
  drawn: { o: string; d: string; persons: number; width: number }[] = [];

  constructor(private geo: GeoData, parent: THREE.Object3D) {
    this.routes = buildRoutes(geo);
    this.group.name = 'flows'; this.recGroup.name = 'recommendations';
    this.ringGeo.rotateX(-Math.PI / 2);
    this.beaconGeo.translate(0, 0.5, 0);
    geo.zones.forEach((z) => {
      const r = new THREE.Mesh(this.ringGeo, this.ringMat); r.position.set(z.center[0], 0.9, -z.center[1]); r.visible = false; r.renderOrder = 6;
      const b = new THREE.Mesh(this.beaconGeo, this.beaconMat); b.position.set(z.center[0], 0.5, -z.center[1]); b.visible = false;
      this.rings.push(r); this.beacons.push(b); this.recGroup.add(r, b);
    });
    parent.add(this.group, this.recGroup);
  }

  update(u: FlowUpdate) {
    this.group.visible = u.show && !!u.mobility;
    if (this.group.visible) {
      const key = `${u.mobility!.variant}-${u.mobility!.seed}-${u.step}`;
      if (key !== this.key) { this.key = key; this.rebuild(u.mobility!, u.step); }
      const t = u.reducedMotion ? 0 : u.time;
      for (const m of this.mats) m.uniforms.uTime.value = t;
    }
    // recomandări
    this.recGroup.visible = u.showRec;
    if (u.showRec) {
      this.geo.zones.forEach((z, i) => {
        const on = u.alertZones.has(z.id);
        const r = this.rings[i], b = this.beacons[i];
        r.visible = on; b.visible = false;
        if (!on) return;
        const R = Math.sqrt(z.m2) * 0.62;
        const k = u.reducedMotion ? 0.5 : (u.time * 0.6) % 1;
        r.scale.setScalar(R * (0.85 + 0.35 * k));
        const chosen = u.mobility?.redirect?.chosen[u.step]?.[i] ?? 0;
        if (chosen > 0) { b.visible = true; b.scale.set(1.6, 6 + 9 * Math.log10(1 + chosen), 1.6); }
      });
    }
  }

  private rebuild(m: MobilityRun, step: number) {
    this.clear();
    const od = m.odPerStep[step];
    const list: { o: number; d: number; n: number }[] = [];
    for (let o = 0; o < 14; o++) for (let d = 0; d < 14; d++) if (o !== d && od[o][d] >= MIN_FLOW_PERSONS) list.push({ o, d, n: od[o][d] });
    list.sort((a, b) => b.n - a.n);
    const top = list.slice(0, MAX_FLOWS);
    const maxN = top[0]?.n ?? 1;
    // ID-urile zonelor din fișierul de mobilitate → indexul din geometrie (după ID, nu după ordine)
    const gi = (mi: number) => this.geo.zones.findIndex((z) => z.id === m.zones[mi]);
    this.drawn = [];
    for (const f of top) {
      const o = gi(f.o), d = gi(f.d);
      if (o < 0 || d < 0) continue;
      const w = FLOW_WIDTH(f.n);
      const path = offsetPolyline(this.routes.path(o, d), w / 2 + 0.6);
      const g = ribbon(path, w, 1.1 + 0.0015 * f.n);
      if (!g) continue;
      let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(STYLE.movement) }, uOpacity: { value: 0.3 + 0.45 * (f.n / maxN) }, uLen: { value: len }, uTail: { value: Math.min(len * 0.4, 10 + Math.sqrt(this.geo.zones[d].m2) * 0.3) } },
      });
      const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 7; mesh.frustumCulled = false;
      this.group.add(mesh); this.meshes.push(mesh); this.mats.push(mat);
      this.drawn.push({ o: m.zones[f.o], d: m.zones[f.d], persons: f.n, width: w });
    }
  }

  private clear() {
    for (const m of this.meshes) { m.geometry.dispose(); m.removeFromParent(); }
    for (const m of this.mats) m.dispose();
    this.meshes = []; this.mats = [];
  }

  dispose() {
    this.clear();
    this.ringGeo.dispose(); this.beaconGeo.dispose(); this.ringMat.dispose(); this.beaconMat.dispose();
    this.group.removeFromParent(); this.recGroup.removeFromParent();
  }
}

export type { M2 };
