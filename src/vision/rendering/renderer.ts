/** Renderer WebGL, lumini și post-procesare (bloom controlat). Fără dependențe de rețea. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { STYLE, MAP_STYLE } from './style';
import type { QualityPreset } from './quality';

export function createRenderer(canvas: HTMLCanvasElement, q: QualityPreset): THREE.WebGLRenderer {
  // antialias pe ecran: în 3D post-procesarea are propriul MSAA; în AR scena se randează direct pe ecran (peste camera)
  const r = new THREE.WebGLRenderer({ canvas, antialias: q.msaa > 0, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = STYLE.exposure;
  r.setClearColor(STYLE.background, 1);
  r.shadowMap.type = THREE.PCFShadowMap;
  // statisticile (apeluri de desenare, triunghiuri) se adună pe tot cadrul, inclusiv trecerile de post-procesare
  r.info.autoReset = false;
  return r;
}

/** numele plăcii video raportat de WebGL (pentru diagnostic și pentru alegerea AUTO) */
export function gpuName(r: THREE.WebGLRenderer): string {
  const gl = r.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}

/** randare fără placă video (emulare software): AUTO pornește atunci direct pe LOW */
export const isSoftwareGpu = (name: string) => /SwiftShader|Basic Render|llvmpipe|softpipe|Software/i.test(name);

export interface Lights {
  group: THREE.Group; moon: THREE.DirectionalLight; setShadows(on: boolean, size: number): void;
  /** modul Hartă (k = 0 → 3D, 1 → Hartă): mai multă lumină ambientală, ca acoperișurile văzute de sus să nu pară găuri negre */
  setMapLook(k: number): void;
  dispose(): void;
}

export function createLights(center: THREE.Vector3): Lights {
  const group = new THREE.Group(); group.name = 'lights';
  const L = STYLE.light;
  const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
  const amb = new THREE.AmbientLight(L.ambient, L.ambientIntensity);
  const moon = new THREE.DirectionalLight(L.moon, L.moonIntensity);
  moon.position.set(center.x - 420, 620, center.z + 260);
  moon.target.position.copy(center);
  const sc = moon.shadow.camera as THREE.OrthographicCamera;
  sc.left = -480; sc.right = 480; sc.top = 480; sc.bottom = -480; sc.near = 10; sc.far = 1800;
  moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.6;
  // (lumina punctiformă „caldă”, cu intensitate 0, a fost scoasă: nu adăuga nimic la imagine, dar fiecare pixel al
  // materialelor iluminate o calcula; imaginea rămâne identică)
  group.add(hemi, amb, moon, moon.target);
  return {
    group, moon,
    setShadows(on, size) {
      moon.castShadow = on;
      if (on && moon.shadow.mapSize.x !== size) { moon.shadow.mapSize.set(size, size); moon.shadow.map?.dispose(); moon.shadow.map = null as unknown as THREE.WebGLRenderTarget; }
    },
    setMapLook(k) { amb.intensity = L.ambientIntensity + (MAP_STYLE.ambient - L.ambientIntensity) * k; },
    dispose() { moon.shadow.map?.dispose(); group.removeFromParent(); },
  };
}

export class Post {
  composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera) {}

  configure(q: QualityPreset, w: number, h: number) {
    this.dispose();
    if (!q.bloom && q.msaa === 0) return;
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(this.renderer, this.target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (q.bloom) {
      const B = STYLE.bloom;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), B.strength, B.radius, B.threshold);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }
  setSize(w: number, h: number) { this.composer?.setPixelRatio(this.renderer.getPixelRatio()); this.composer?.setSize(w, h); }

  /** randare directă pe ecran (fără ținta intermediară și fără bloom); antialiasing-ul rămâne cel al canvasului */
  private direct = false;
  /**
   * Modul Hartă (k = 0 → 3D, k = 1 → hartă): bloom-ul se stinge în prima jumătate a tranziției (harta trebuie să fie
   * clară, nu „încețoșată”), apoi scena se randează direct, ca la calitatea scăzută: trecerile de bloom și copia
   * finală nu se mai fac deloc.
   */
  setMapLook(k: number) {
    if (this.bloom) { this.bloom.strength = STYLE.bloom.strength * Math.max(0, 1 - 2 * k); this.bloom.enabled = k < 0.5; }
    this.direct = k >= 0.5;
  }
  render(dt: number) { if (this.composer && !this.direct) this.composer.render(dt); else this.renderer.render(this.scene, this.camera); }
  dispose() {
    this.bloom?.dispose(); this.bloom = null;
    if (this.composer) { for (const p of this.composer.passes) (p as unknown as { dispose?: () => void }).dispose?.(); this.composer.dispose(); }
    this.composer = null;
    this.target?.dispose(); this.target = null;
  }
}
