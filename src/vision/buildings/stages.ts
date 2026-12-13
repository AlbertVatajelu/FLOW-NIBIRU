/** Scenele: platformă, perete LED, acoperiș pe turnuri de truss, fascicule discrete. Înălțimi ESTIMATE (vizual). */
import * as THREE from 'three';
import type { Facility, M2 } from '../core/types';
import { ESTIMATED_HEIGHTS_M } from '../rendering/style';

export function ledTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, '#6b4bb8'); grd.addColorStop(0.5, '#ff7fc4'); grd.addColorStop(1, '#6b4bb8');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 64);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < 256; x += 4) g.fillRect(x, 0, 1, 64);
  for (let y = 0; y < 64; y += 4) g.fillRect(0, y, 256, 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Construiește o scenă în cadrul local al facilității. Fața scenei (spre public) e orientată spre `audience`
 * (centrul zonei care conține scena) — ORIENTARE ESTIMATĂ, documentată în docs/INALTIMI-ESTIMATE.md.
 */
export function buildStage(f: Facility, audience: M2, opts: { beams: boolean }): { group: THREE.Group; dispose(): void; anim: { update(t: number, reducedMotion: boolean): void } } {
  const group = new THREE.Group(); group.name = `stage:${f.name}`;
  const disp: { dispose(): void }[] = [];
  const a = (f.angleDeg * Math.PI) / 180;
  // axa lungă u (lățimea w), axa v (adâncimea d); fața = ±v, cea care privește spre public
  const vx = -Math.sin(a), vy = Math.cos(a);
  const toAud = [audience[0] - f.at[0], audience[1] - f.at[1]];
  const front = Math.sign(toAud[0] * vx + toAud[1] * vy) || 1;
  const H = Math.min(ESTIMATED_HEIGHTS_M.scena, Math.max(5, f.w * 0.42));
  const w = f.w, d = f.d, deckH = Math.min(1.8, H * 0.13);

  const dark = new THREE.MeshStandardMaterial({ color: '#1d1620', roughness: 0.7, metalness: 0.2 });
  const truss = new THREE.MeshStandardMaterial({ color: '#77708a', roughness: 0.4, metalness: 0.7, emissive: new THREE.Color('#1b1824') });
  const led = ledTexture();
  const ledMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: new THREE.Color('#ffffff'), emissiveMap: led, emissiveIntensity: 1.25, roughness: 0.6 });
  disp.push(dark, truss, led, ledMat);

  const box = (sx: number, sy: number, sz: number, m: THREE.Material, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(sx, sy, sz); disp.push(g);
    const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  // cadrul local: X = u (lățime), Z = −v (adâncime; în lume Z = −N). Fața privește spre −Z·front.
  box(w, deckH, d, dark, 0, deckH / 2, 0);
  const backZ = front * (d / 2 - 0.6); // în cadrul local, v pozitiv → Z negativ
  const wall = box(w * 0.92, H - deckH, 0.8, ledMat, 0, deckH + (H - deckH) / 2, backZ);
  if (front < 0) wall.rotation.y = Math.PI; // fața LED spre public
  box(w + 1.5, 0.9, d + 1, dark, 0, H + 0.45, 0);
  const tw = Math.max(0.5, Math.min(1.1, w * 0.025));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(tw, H, tw, truss, sx * (w / 2 + 0.3), H / 2, sz * (d / 2 + 0.2));
  // fascicule (decor): conuri aditive slabe, din tavan spre public
  if (opts.beams && w > 20) {
    const beamMat = new THREE.MeshBasicMaterial({ color: '#ffd6ef', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    disp.push(beamMat);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const L = H * 1.6;
      const cg = new THREE.ConeGeometry(3.2, L, 16, 1, true); cg.translate(0, -L / 2, 0); disp.push(cg);
      const cone = new THREE.Mesh(cg, beamMat);
      cone.position.set(-w / 2 + (w * (i + 0.5)) / n, H, 0);
      cone.rotation.x = front * 0.75; cone.rotation.z = (i - (n - 1) / 2) * 0.12;
      cone.userData.z0 = cone.rotation.z; cone.userData.i = i;
      group.add(cone);
    }
  }
  // fasciculele mătură încet scena (decor, oprite la „mișcare redusă”)
  const coneList = group.children.filter((o) => o.userData.z0 !== undefined) as THREE.Mesh[];
  const anim = {
    update(t: number, reducedMotion: boolean) {
      for (const c of coneList) {
        const i = c.userData.i as number;
        c.rotation.z = (c.userData.z0 as number) + (reducedMotion ? 0 : 0.32 * Math.sin(t * 0.55 + i * 1.3));
      }
    },
  };
  // poziționare în lume: rotația unghiului facilității în jurul verticalei
  group.position.set(f.at[0], 0.35, -f.at[1]);
  group.rotation.y = a;
  return { group, anim, dispose: () => { for (const d2 of disp) d2.dispose(); group.removeFromParent(); } };
}
