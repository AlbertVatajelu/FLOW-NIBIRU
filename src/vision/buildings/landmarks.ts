/**
 * Repere: roata panoramică, caruselul, planetele din Muzeul Planetelor, turnurile de lumini ale Arenei.
 * Planetele (SPHERES) vin din harta proprie FLOW, desenată după „Harta oficială 2026” (09-harta §6), în unități;
 * le trecem în metri cu afina completă. Razele în metri = rază × √|det| (≈ 0,503 m/unitate).
 */
import * as THREE from 'three';
import type { Facility } from '../core/types';
import { unitsToMeters, affineSummary } from '../map/coordinates';
import { ESTIMATED_HEIGHTS_M } from '../rendering/style';

/** 09-harta §6 SPHERES: [x, y, rază (unități), culoare deschisă, culoare închisă, tip] */
export const SPHERES: [number, number, number, string, string, 'planet' | 'saturn' | 'dome'][] = [
  [941, 648, 32, '#f0a35a', '#8a4318', 'planet'],
  [1052, 600, 15, '#cfe3ea', '#4f7482', 'planet'],
  [1097, 556, 19, '#b9846a', '#4f2f22', 'planet'],
  [1153, 548, 12, '#e6dca8', '#857a45', 'planet'],
  [1132, 636, 23, '#ff8fc4', '#8c2f63', 'planet'],
  [1186, 640, 21, '#d2a56d', '#6b4a22', 'planet'],
  [1120, 676, 16, '#a9b6f0', '#414a8a', 'planet'],
  [912, 748, 19, '#d9cfc0', '#6f6657', 'saturn'],
  [1029, 770, 25, '#a8544a', '#4a1d18', 'planet'],
  [1182, 716, 13, '#6f8df0', '#27357a', 'planet'],
  [1040, 548, 10, '#f3b59b', '#8d4f3a', 'planet'],
  [1334, 584, 15, '#d9d6e6', '#5a566c', 'dome'],
  [1414, 584, 13, '#d9d6e6', '#5a566c', 'dome'],
  [1495, 566, 16, '#d9d6e6', '#5a566c', 'dome'],
];

type Disp = { dispose(): void };

export interface Animated { update(t: number, reducedMotion: boolean): void }

export function buildPlanets(): { group: THREE.Group; disposables: Disp[] } {
  const group = new THREE.Group(); group.name = 'planets';
  const disposables: Disp[] = [];
  const k = affineSummary().scale;
  const light = new THREE.Vector3(-0.5, 0.75, 0.4).normalize();
  for (const [u, v, r, c1, c2, kind] of SPHERES) {
    const [E, N] = unitsToMeters(u, v);
    const R = r * k;
    const geo = kind === 'dome' ? new THREE.SphereGeometry(R, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(R, 40, 28);
    // gradient deschis → închis după direcția luminii (ca gradientele radiale din harta 2D)
    const n = geo.getAttribute('normal'), cols: number[] = [], A = new THREE.Color(c1), B = new THREE.Color(c2), tmp = new THREE.Color();
    for (let i = 0; i < n.count; i++) {
      const t = 0.5 + 0.5 * (n.getX(i) * light.x + n.getY(i) * light.y + n.getZ(i) * light.z);
      tmp.copy(B).lerp(A, Math.pow(t, 0.9)); cols.push(tmp.r, tmp.g, tmp.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'dome' ? 0.35 : 0.65, metalness: kind === 'dome' ? 0.3 : 0.05, emissive: new THREE.Color(c2), emissiveIntensity: kind === 'dome' ? 0.15 : 0.35 });
    const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.set(E, kind === 'dome' ? 0.35 : R * 0.82 + 0.35, -N);
    group.add(mesh); disposables.push(geo, m);
    if (kind === 'saturn') {
      const rg = new THREE.RingGeometry(R * 1.35, R * 1.85, 64);
      const rm = new THREE.MeshStandardMaterial({ color: '#d9cfc0', side: THREE.DoubleSide, transparent: true, opacity: 0.8, emissive: new THREE.Color('#6f6657'), emissiveIntensity: 0.4 });
      const ring = new THREE.Mesh(rg, rm); ring.rotation.set(-Math.PI / 2 + 0.45, 0, -0.24); ring.position.copy(mesh.position);
      group.add(ring); disposables.push(rg, rm);
    }
  }
  return { group, disposables };
}

/** Roata panoramică: diametru ESTIMAT din amprentă; se rotește lent (oprită la „mișcare redusă”). */
export function buildFerrisWheel(f: Facility): { group: THREE.Group; disposables: Disp[]; anim: Animated } {
  const group = new THREE.Group(); group.name = 'ferris-wheel';
  const disposables: Disp[] = [];
  const R = Math.min(ESTIMATED_HEIGHTS_M.roata / 2, Math.max(f.w, f.d) * 0.5);
  const hub = R + 2.5;
  const metal = new THREE.MeshStandardMaterial({ color: '#8d88a0', roughness: 0.4, metalness: 0.7 });
  const rimM = new THREE.MeshStandardMaterial({ color: '#2a1a28', emissive: new THREE.Color('#ffa0d1'), emissiveIntensity: 1.4, roughness: 0.5 });
  const cabM = new THREE.MeshStandardMaterial({ color: '#e9e6f2', emissive: new THREE.Color('#f4d9a6'), emissiveIntensity: 0.6 });
  disposables.push(metal, rimM, cabM);
  const wheel = new THREE.Group(); wheel.position.y = hub;
  const rim = new THREE.TorusGeometry(R, 0.28, 8, 96); disposables.push(rim);
  wheel.add(new THREE.Mesh(rim, rimM));
  const rim2 = new THREE.TorusGeometry(R * 0.55, 0.12, 6, 64); disposables.push(rim2);
  wheel.add(new THREE.Mesh(rim2, metal));
  const spoke = new THREE.CylinderGeometry(0.08, 0.08, R, 4); spoke.translate(0, R / 2, 0); disposables.push(spoke);
  const cab = new THREE.BoxGeometry(1.3, 1.6, 1.3); disposables.push(cab);
  const cabins: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const s = new THREE.Mesh(spoke, metal); s.rotation.z = ang; wheel.add(s);
    const c = new THREE.Mesh(cab, cabM); c.position.set(-Math.sin(ang) * R, Math.cos(ang) * R - 1, 0); wheel.add(c); cabins.push(c);
  }
  group.add(wheel);
  const leg = new THREE.CylinderGeometry(0.25, 0.35, Math.hypot(hub, R * 0.45), 6); disposables.push(leg);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const l = new THREE.Mesh(leg, metal); l.position.set(sx * R * 0.22, hub / 2, sz * 1.6); l.rotation.z = -sx * Math.atan2(R * 0.45, hub); group.add(l);
  }
  const a = (f.angleDeg * Math.PI) / 180;
  group.position.set(f.at[0], 0.35, -f.at[1]);
  group.rotation.y = a; // planul roții conține axa lungă a amprentei
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return {
    group, disposables,
    anim: { update(t, reduced) { if (reduced) return; wheel.rotation.z = t * 0.06; for (const c of cabins) c.rotation.z = -wheel.rotation.z; } },
  };
}

/** Caruselul din Parcul de distracții (formă ESTIMATĂ). */
export function buildCarousel(f: Facility): { group: THREE.Group; disposables: Disp[]; anim: Animated } {
  const group = new THREE.Group(); group.name = 'carousel';
  const r = Math.min(f.w, f.d) * 0.45;
  const base = new THREE.CylinderGeometry(r, r * 1.05, 1, 24);
  const roof = new THREE.ConeGeometry(r * 1.12, r * 0.6, 24);
  const pole = new THREE.CylinderGeometry(0.4, 0.4, 5, 8);
  const mBase = new THREE.MeshStandardMaterial({ color: '#3a2438', roughness: 0.7 });
  const mRoof = new THREE.MeshStandardMaterial({ color: '#f4dbe8', emissive: new THREE.Color('#e58abb'), emissiveIntensity: 0.55, roughness: 0.6 });
  const mPole = new THREE.MeshStandardMaterial({ color: '#ddbb63', metalness: 0.6, roughness: 0.3, emissive: new THREE.Color('#3a2f12') });
  const top = new THREE.Group();
  const b = new THREE.Mesh(base, mBase); b.position.y = 0.5; group.add(b);
  const p = new THREE.Mesh(pole, mPole); p.position.y = 3.5; group.add(p);
  const rf = new THREE.Mesh(roof, mRoof); rf.position.y = 6 + r * 0.3; top.add(rf); group.add(top);
  group.position.set(f.at[0], 0.35, -f.at[1]);
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, disposables: [base, roof, pole, mBase, mRoof, mPole], anim: { update(t, reduced) { if (!reduced) top.rotation.y = t * 0.25; } } };
}
