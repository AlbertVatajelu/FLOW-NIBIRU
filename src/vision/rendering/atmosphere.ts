/**
 * Atmosfera de noapte (DOAR decor, nu reprezintă date): cerul în gradient, stelele care sclipesc, luna,
 * o grilă discretă de „digital twin” peste incintă și un val de scanare care pleacă periodic din centrul festivalului.
 * Culori: albastrul FLOW și nuanțe neutre; niciodată verde/galben/roșu (acelea înseamnă stare).
 */
import * as THREE from 'three';
import type { GeoData } from '../core/types';
import { STYLE } from './style';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uMoonDir;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.45));
  // strălucirea discretă de deasupra orizontului (pornește de la culoarea ceții, ca terenul să se topească în cer)
  float east = 0.6 + 0.4 * clamp(vDir.x, -1.0, 1.0);
  c += uGlow * pow(1.0 - h, 7.0) * smoothstep(0.0, 0.06, h) * east;
  // halo în jurul lunii
  float m = max(dot(normalize(vDir), uMoonDir), 0.0);
  c += vec3(0.55, 0.62, 0.9) * (pow(m, 90.0) * 0.35 + pow(m, 12.0) * 0.05);
  gl_FragColor = vec4(c, 1.0);
}`;

const STAR_VERT = /* glsl */ `
attribute float aSize; attribute float aPhase;
uniform float uTime; uniform float uPx;
varying float vA;
void main() {
  vA = 0.55 + 0.45 * sin(uTime * (0.7 + aPhase * 1.6) + aPhase * 40.0);
  gl_PointSize = aSize * uPx;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const STAR_FRAG = /* glsl */ `
varying float vA;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  gl_FragColor = vec4(vec3(0.86, 0.9, 1.0), a * a * vA);
}`;

const HOLO_VERT = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXZ = w.xz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const HOLO_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec2 uCenter; uniform float uTime; uniform float uRadius; uniform float uPulse; uniform float uGrid; uniform float uReveal;
varying vec2 vXZ;
float line(float x, float w) { float f = abs(fract(x) - 0.5); return 1.0 - smoothstep(0.0, w, 0.5 - f); }
void main() {
  vec2 q = vXZ - uCenter;
  float r = length(q);
  float edge = 1.0 - smoothstep(uRadius * 0.38, uRadius * 0.8, r);
  // grila de 20 m, foarte discretă, cu linii mai clare la 100 m
  float g = max(line(vXZ.x / 20.0, 0.03), line(vXZ.y / 20.0, 0.03)) * 0.35
          + max(line(vXZ.x / 100.0, 0.008), line(vXZ.y / 100.0, 0.008)) * 0.45;
  float a = g * uGrid * edge;
  // valul de scanare: un inel care pornește din centru la fiecare 7 s
  if (uPulse > 0.0) {
    float T = 7.0;
    float k = fract(uTime / T);
    float R = k * uRadius * 1.15;
    float ring = (1.0 - smoothstep(0.0, 14.0, abs(r - R))) * (1.0 - k) * (1.0 - k);
    float trail = (1.0 - smoothstep(R - 90.0, R, r)) * step(r, R) * 0.18 * (1.0 - k);
    a += (ring * 0.55 * (0.35 + 0.65 * edge) + trail * g * 3.0) * uPulse;
  }
  // dezvăluirea (AR): un front care trece o singură dată peste machetă
  if (uReveal >= 0.0 && uReveal < 1.0) {
    float R2 = uReveal * uRadius * 1.2;
    a += (1.0 - smoothstep(0.0, 10.0, abs(r - R2))) * 1.4 + step(r, R2) * g * 1.5 * (1.0 - uReveal);
  }
  gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
}`;

export class Atmosphere {
  /** cerul, stelele, luna: ascunse în AR (acolo fundalul e imaginea camerei) */
  readonly sky = new THREE.Group();
  /** grila și valul de scanare peste incintă (rămân și în AR, decupate odată cu macheta) */
  readonly holo: THREE.Mesh;
  private holoMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private disp: { dispose(): void }[] = [];
  private arLook = false;
  private skyDome!: THREE.Mesh;
  /** calitatea permite cerul în gradient și grila; 1 = grila întreagă, 0 = stinsă (modul Hartă) */
  private rich = true;
  private mapFade = 1;

  constructor(geo: GeoData, center: THREE.Vector3, moonPos: THREE.Vector3, opts: { stars: number }) {
    this.sky.name = 'sky';
    const moonDir = moonPos.clone().sub(center).normalize();
    // cerul: o sferă mare, desenată prima, fără ceață
    const skyGeo = new THREE.SphereGeometry(6000, 48, 24);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uZenith: { value: new THREE.Color('#020208') }, uHorizon: { value: new THREE.Color(STYLE.fog.color) }, uGlow: { value: new THREE.Color('#10142e') }, uMoonDir: { value: moonDir } },
    });
    const sky = new THREE.Mesh(skyGeo, skyMat); sky.name = 'sky-dome'; sky.renderOrder = -10; sky.frustumCulled = false;
    this.skyDome = sky;
    sky.position.copy(center);
    this.sky.add(sky); this.disp.push(skyGeo, skyMat);

    // stelele: puncte pe emisfera de sus (pseudo-aleatoriu determinist, aceeași boltă la fiecare pornire)
    let seed = 20301;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = opts.stars, pos = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = rnd(), v = rnd();
      const th = u * Math.PI * 2, y = 0.08 + 0.92 * Math.pow(v, 0.8);
      const rr = Math.sqrt(1 - y * y), R = 5600;
      pos[i * 3] = center.x + Math.cos(th) * rr * R; pos[i * 3 + 1] = y * R; pos[i * 3 + 2] = center.z + Math.sin(th) * rr * R;
      size[i] = 0.8 + Math.pow(rnd(), 6) * 3.2; phase[i] = rnd();
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    sg.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.starMat = new THREE.ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uPx: { value: 1 } } });
    const stars = new THREE.Points(sg, this.starMat); stars.name = 'stars'; stars.renderOrder = -9; stars.frustumCulled = false;
    this.sky.add(stars); this.disp.push(sg, this.starMat);

    // luna: un disc cu halo (sprite), în direcția luminii lunii
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g2 = c.getContext('2d')!;
    const grd = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(240,244,255,1)'); grd.addColorStop(0.16, 'rgba(225,232,255,1)'); grd.addColorStop(0.2, 'rgba(185,198,255,0.35)'); grd.addColorStop(1, 'rgba(185,198,255,0)');
    g2.fillStyle = grd; g2.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mm = new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, transparent: true });
    const moon = new THREE.Sprite(mm); moon.name = 'moon'; moon.renderOrder = -8;
    moon.position.copy(center).addScaledVector(moonDir, 5400); moon.scale.setScalar(520);
    this.sky.add(moon); this.disp.push(tex, mm);

    // grila + valul de scanare, peste incintă
    const xs = geo.outline.pts.map((p) => p[0]), ns = geo.outline.pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cn = (Math.min(...ns) + Math.max(...ns)) / 2;
    const radius = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ns) - Math.min(...ns)) / 2 + 40;
    const hg = new THREE.PlaneGeometry(radius * 2, radius * 2); hg.rotateX(-Math.PI / 2); hg.translate(cx, 0.7, -cn);
    this.holoMat = new THREE.ShaderMaterial({
      vertexShader: HOLO_VERT, fragmentShader: HOLO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uColor: { value: new THREE.Color(STYLE.flow) }, uCenter: { value: new THREE.Vector2(cx, -cn) }, uTime: { value: 0 }, uRadius: { value: radius }, uPulse: { value: 1 }, uGrid: { value: 0.16 }, uReveal: { value: -1 } },
    });
    this.holo = new THREE.Mesh(hg, this.holoMat); this.holo.name = 'holo'; this.holo.renderOrder = 1;
    this.disp.push(hg, this.holoMat);
  }

  /**
   * Calitatea scăzută păstrează doar stelele și luna: cerul în gradient și grila acoperă tot ecranul, iar pe
   * dispozitivele slabe (sau pe randare software) fiecare pixel în plus contează.
   */
  setQuality(name: 'low' | 'medium' | 'high') { this.rich = name !== 'low'; this.skyDome.visible = this.rich; this.applyHolo(); }

  /**
   * Modul Hartă (k = 0 → 3D, k = 1 → hartă): grila și valul de scanare se sting în prima jumătate a tranziției
   * (de sus ar acoperi toată harta cu linii), apoi stratul nu se mai desenează deloc.
   */
  setMapLook(k: number) {
    const f = Math.max(0, 1 - 2 * k);
    if (f === this.mapFade) return;
    this.mapFade = f; this.applyHolo();
  }

  private applyHolo() {
    this.holo.visible = this.rich && this.mapFade > 0;
    this.holoMat.uniforms.uGrid.value = (this.arLook ? 0.4 : 0.16) * this.mapFade;
  }

  /** `px` = pixeli fizici pe pixel CSS (mărimea stelelor rămâne aceeași pe ecrane dense) */
  update(t: number, px: number, reducedMotion: boolean) {
    this.starMat.uniforms.uTime.value = reducedMotion ? 0 : t;
    this.starMat.uniforms.uPx.value = px;
    this.holoMat.uniforms.uTime.value = t;
    this.holoMat.uniforms.uPulse.value = reducedMotion || this.arLook ? 0 : this.mapFade;
  }

  /** AR: grila mai vizibilă pe machetă, fără valul periodic; `reveal` ∈ [0, 1) = frontul de dezvăluire, −1 = oprit */
  setARLook(on: boolean) { this.arLook = on; this.applyHolo(); }
  setReveal(k: number) { this.holoMat.uniforms.uReveal.value = k; }

  dispose() { for (const d of this.disp) d.dispose(); this.sky.removeFromParent(); this.holo.removeFromParent(); }
}
