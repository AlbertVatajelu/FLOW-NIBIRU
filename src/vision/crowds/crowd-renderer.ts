/**
 * Mulțimea: particule ILUSTRATIVE, nu traiectorii individuale. Numărul de particule vizibile într-o zonă =
 * ocupare / R (R = persoane pe particulă, din presetul de calitate; afișat în legendă). Pozițiile sunt eșantionate
 * determinist în amprenta zonei (fără clădiri solide, doar în incintă, cu preferință lângă alei); mișcarea e o
 * oscilație mică în jurul punctului de bază. Identitatea particulelor e stabilă: particula k a zonei z e vizibilă
 * dacă k < ocupare/R, deci la schimbarea pasului apar/dispar câteva, fără teleportări. Un singur draw call.
 */
import * as THREE from 'three';
import type { GeoData, M2 } from '../core/types';
import { parkMiller, segDist } from '../map/geometry';
import { pointInPolygon } from '../map/coordinates';
import { glowSprite } from '../map/ground';
import { STYLE, MAP_STYLE } from '../rendering/style';

const VERT = /* glsl */ `
uniform float uCount[14];
uniform vec3 uColor[14];
uniform float uTime;
uniform float uScale;
uniform float uSize;
uniform float uMotion;
uniform float uSelected;
attribute float aZone;
attribute float aRank;
attribute float aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
  int z = int(aZone + 0.5);
  float count = uCount[z];
  float a = clamp(count - aRank, 0.0, 1.0);
  vAlpha = a;
  vec3 p = position;
  float t = uTime * uMotion;
  p.x += sin(t * (0.35 + 0.25 * fract(aSeed * 7.13)) + aSeed * 6.283) * 1.4;
  p.z += cos(t * (0.3 + 0.25 * fract(aSeed * 3.71)) + aSeed * 12.57) * 1.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sel = (abs(aZone - uSelected) < 0.5) ? 1.25 : 1.0;
  gl_PointSize = a > 0.0 ? uSize * sel * uScale / max(1.0, -mv.z) : 0.0;
  vColor = uColor[z];
}`;
// uCrisp: 0 = punct moale (3D), 1 = disc cu margine netă (Hartă, văzut de sus)
const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uCrisp;
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha <= 0.0) discard;
  vec4 s = texture2D(uMap, gl_PointCoord);
  float disc = 1.0 - smoothstep(0.32, 0.5, length(gl_PointCoord - 0.5));
  float alpha = mix(s.a, disc, uCrisp) * vAlpha;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(vColor * mix(0.5 + 0.45 * s.r, 0.95, uCrisp), alpha * mix(0.8, 0.9, uCrisp));
}`;

export class CrowdRenderer {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly geometry: THREE.BufferGeometry;
  /** câte particule are fiecare zonă alocate (maxim pe toate rulările / R) */
  readonly capacity: number[];
  readonly personsPerParticle: number;
  private texture: THREE.Texture;
  private base = new THREE.Color(STYLE.crowd.base);
  private statusColors = STYLE.status.map((c) => new THREE.Color(c));

  /** mărimea de bază a particulei (aceeași „masă” vizuală la 10/20/40 persoane pe particulă) */
  private baseSize: number;

  constructor(geo: GeoData, maxOccByZone: number[], personsPerParticle: number, solids: M2[][]) {
    this.personsPerParticle = personsPerParticle;
    this.baseSize = STYLE.crowd.size * Math.sqrt(personsPerParticle / 10);
    this.capacity = maxOccByZone.map((m) => Math.ceil(m / personsPerParticle));
    const total = this.capacity.reduce((a, b) => a + b, 0);
    const pos = new Float32Array(total * 3), zone = new Float32Array(total), rank = new Float32Array(total), seed = new Float32Array(total);
    const outline = geo.outline.pts;
    const walkSegs = geo.walk.edges.map(([i, j]) => [geo.walk.nodes[i], geo.walk.nodes[j]] as [M2, M2]);
    let k = 0;
    geo.zones.forEach((z, zi) => {
      const rnd = parkMiller(1000 + zi * 7919);
      const [p0, p1, , p3] = z.quad; // paralelogram: p0 + s·(p1 − p0) + t·(p3 − p0)
      const nearSegs = walkSegs.filter(([a, b]) => pointInPolygon(a, z.quad) || pointInPolygon(b, z.quad));
      for (let r = 0; r < this.capacity[zi]; r++) {
        let p: M2 = z.center;
        for (let tries = 0; tries < 40; tries++) {
          const s = rnd(), t = rnd();
          const c: M2 = [p0[0] + s * (p1[0] - p0[0]) + t * (p3[0] - p0[0]), p0[1] + s * (p1[1] - p0[1]) + t * (p3[1] - p0[1])];
          if (!pointInPolygon(c, outline)) continue;
          if (solids.some((poly) => pointInPolygon(c, poly))) continue;
          // preferință pentru alei/pavaj: candidații departe de rețea sunt acceptați doar uneori
          if (nearSegs.length && tries < 20) {
            let d = Infinity; for (const [a, b] of nearSegs) { d = Math.min(d, segDist(c, a, b)); if (d < 6) break; }
            if (d > 14 && rnd() < 0.55) continue;
          }
          p = c; break;
        }
        pos[k * 3] = p[0]; pos[k * 3 + 1] = 1.25; pos[k * 3 + 2] = -p[1];
        zone[k] = zi; rank[k] = r; seed[k] = rnd();
        k++;
      }
    });
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometry.setAttribute('aZone', new THREE.BufferAttribute(zone, 1));
    this.geometry.setAttribute('aRank', new THREE.BufferAttribute(rank, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.geometry.computeBoundingSphere();
    this.texture = glowSprite();
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uCount: { value: new Array(14).fill(0) },
        uColor: { value: Array.from({ length: 14 }, () => new THREE.Color('#ffffff')) },
        uTime: { value: 0 }, uScale: { value: 600 }, uSize: { value: this.baseSize }, uMotion: { value: 1 }, uSelected: { value: -1 },
        uMap: { value: this.texture }, uCrisp: { value: 0 },
      },
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'crowd';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  get particleCount() { return this.capacity.reduce((a, b) => a + b, 0); }

  /**
   * `occ` = ocuparea vizuală (persoane) pe zonă, în ordinea zonelor din geo; `level` = starea numerică;
   * `mapK` = aspectul de hartă (0 → 3D, 1 → Hartă): particule mai mici, cu margine netă (numărul lor nu se schimbă).
   * `time` = timpul mișcării conduse de simulare (Timeline.motionTime, s), NU ceasul cadrelor: pe pauză particulele
   * stau pe loc chiar dacă se mișcă camera, iar pozițiile sunt o funcție de (pas + fază), la orice rată de cadre.
   */
  update(occ: number[], level: number[], time: number, viewportHeight: number, fovDeg: number, reducedMotion: boolean, selectedIndex: number, mapK = 0) {
    const u = this.material.uniforms;
    const counts = u.uCount.value as number[];
    const cols = u.uColor.value as THREE.Color[];
    // de la jumătatea tranziției spre hartă scena se randează direct pe ecran; shaderul nu are conversie de culoare,
    // deci culoarea se dă deja în sRGB (ca să arate la fel ca prin post-procesare)
    const direct = mapK >= 0.5;
    for (let z = 0; z < counts.length; z++) {
      counts[z] = Math.min(this.capacity[z] ?? 0, Math.max(0, occ[z] ?? 0) / this.personsPerParticle);
      cols[z].copy(this.base).lerp(this.statusColors[level[z] ?? 0], STYLE.crowd.tintStrength);
      if (direct) cols[z].convertLinearToSRGB();
    }
    u.uCrisp.value = mapK;
    u.uSize.value = this.baseSize * (1 + (MAP_STYLE.crowdSize - 1) * mapK);
    u.uTime.value = time;
    u.uMotion.value = reducedMotion ? 0 : 1;
    u.uSelected.value = selectedIndex;
    u.uScale.value = viewportHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  /** câte particule sunt vizibile acum (pentru statistici) */
  visibleCount(): number { return (this.material.uniforms.uCount.value as number[]).reduce((a, b) => a + Math.floor(b), 0); }

  dispose() { this.geometry.dispose(); this.material.dispose(); this.texture.dispose(); this.points.removeFromParent(); }
}
