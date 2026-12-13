/**
 * SIMULARE de marker (pentru test fără cameră): planșa tipăribilă e randată pe un plan, privită de o cameră virtuală
 * care se mișcă lent în jurul ei. Cadrele trec prin ACELAȘI lanț ca imaginea camerei reale (detecție → poziție →
 * netezire → randare). Verifică software-ul, nu și camera unui telefon. Afișată mereu cu eticheta „SIMULARE”.
 */
import * as THREE from 'three';
import { BOARD } from './marker-board';

export class SimSource {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam: THREE.PerspectiveCamera;
  private tex: THREE.Texture | null = null;
  private plane: THREE.Mesh;
  private t = 0;
  ready: Promise<void>;
  /** pentru diagnostic: ascunde planșa câteva secunde (testează „marker pierdut” și revenirea) */
  hideUntil = 0;

  constructor(svgUrl: string, readonly width = 960, readonly height = 540, fovLongDeg = 64) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width; this.canvas.height = height;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1); this.renderer.setSize(width, height, false);
    this.renderer.setClearColor('#6b6158', 1); // „masa”
    const vfov = (2 * Math.atan(Math.tan(((fovLongDeg * Math.PI) / 180) / 2) * (height / width)) * 180) / Math.PI;
    this.cam = new THREE.PerspectiveCamera(vfov, width / height, 10, 5000);
    const g = new THREE.PlaneGeometry(BOARD.page.w, BOARD.page.h);
    this.plane = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    // planul planșei în XY, x spre dreapta, y în sus (pagina e privită de sus)
    this.scene.add(this.plane);
    this.ready = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = 2376; c.height = 1680; // 8 px/mm
        const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
        (this.plane.material as THREE.MeshBasicMaterial).map = this.tex; (this.plane.material as THREE.MeshBasicMaterial).needsUpdate = true;
        res();
      };
      img.onerror = () => rej(new Error('planșa-marker nu a putut fi încărcată pentru simulare'));
      img.src = svgUrl;
    });
  }

  /** avansează simularea și randează cadrul „camerei” */
  step(dt: number) {
    this.t += dt;
    const t = this.t;
    const hidden = performance.now() < this.hideUntil;
    this.plane.visible = !hidden;
    // orbită lentă: 380–520 mm deasupra foii, înclinată 35–55°, cu puțin tremur de mână
    const r = 470 + 60 * Math.sin(t * 0.21), tilt = THREE.MathUtils.degToRad(44 + 9 * Math.sin(t * 0.33)), az = -Math.PI / 2 + 0.55 * Math.sin(t * 0.17);
    const shake = (k: number) => 1.6 * Math.sin(t * 7.3 + k) + 0.9 * Math.sin(t * 11.1 + 2 * k);
    this.cam.position.set(r * Math.sin(tilt) * Math.cos(az) + shake(1), r * Math.sin(tilt) * Math.sin(az) + shake(2), r * Math.cos(tilt));
    this.cam.up.set(0, 0, 1);
    this.cam.lookAt(shake(3) * 2, shake(4) * 2, 0);
    this.renderer.render(this.scene, this.cam);
  }

  dispose() {
    this.tex?.dispose(); this.plane.geometry.dispose(); (this.plane.material as THREE.Material).dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
