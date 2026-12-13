/**
 * Camera și controalele: orbitare, deplasare, zoom, revenire, focalizare pe zonă, tranziții line.
 * Modul Hartă: vedere de sus, cu orientarea hărții FLOW (axa u a pânzei spre dreapta). Modul 3D: vedere oblică.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ALIGNMENT } from '../map/coordinates';
import type { Mode } from '../core/types';

/** azimutul (în jurul verticalei) la care axa u a pânzei FLOW apare spre dreapta pe ecran */
const MAP_AZIMUTH = Math.atan2(ALIGNMENT.d, ALIGNMENT.a); // ≈ −19,5°

export interface View { target: THREE.Vector3; distance: number; polar: number; azimuth: number }
/** marginile ocupate de interfață (px CSS): sus, dreapta, jos, stânga */
export interface Insets { t: number; r: number; b: number; l: number }
const NO_INSETS: Insets = { t: 0, r: 0, b: 0, l: 0 };

/**
 * Semi-dimensiunile (m) ale festivalului folosite la încadrare, calibrate pe 1600×900 (≈ 760 m în 3D, ≈ 1000 m pe hartă).
 * Pe ecranele în portret, vederea se rotește cu 90° ca latura lungă a festivalului să stea pe verticală.
 */
// semi-extinderile (m) încadrate la pornire; mai strânse decât înainte (518 m), ca festivalul să umple spațiul liber
// dintre bare și panouri (incinta are ≈ 530 m pe axa lungă), cu o margine mică
const FIT = { land3d: [250, 170], landMap: [260, 215], port3d: [215, 300], portMap: [215, 360] } as const;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private tween: { from: View; to: View; t: number; dur: number } | null = null;
  readonly home3d: View;
  readonly homeMap: View;
  /** după prima interacțiune (sau o mișcare cerută), redimensionarea nu mai repoziționează camera */
  private touched = false;
  private mode: Mode = '3d';
  private vw = 1; private vh = 1;
  private fitIns: Insets = NO_INSETS;
  /** deplasarea centrului proiecției (px), ca festivalul să stea în spațiul liber dintre panouri */
  private off = { x: 0, y: 0 }; private offTo = { x: 0, y: 0 };

  constructor(dom: HTMLElement, readonly center: THREE.Vector3) {
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 9000);
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 40;
    this.controls.maxDistance = 2600;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.home3d = { target: center.clone().add(new THREE.Vector3(40, 0, 10)), distance: 760, polar: 0.9, azimuth: MAP_AZIMUTH };
    this.homeMap = { target: center.clone().add(new THREE.Vector3(40, 0, 10)), distance: 980, polar: 0.0001, azimuth: MAP_AZIMUTH };
    this.apply(this.home3d);
    // utilizatorul ia controlul: oprește orice mișcare automată (intro, zbor spre zonă)
    this.controls.addEventListener('start', () => { this.touched = true; this.tween = null; });
  }

  /**
   * Spațiul liber al ecranului: `fit` = marginile fixe (bara de sus, timeline-ul) folosite la încadrarea de pornire;
   * `shift` = marginile actuale (inclusiv panoul deschis) spre care se mută lin centrul proiecției.
   */
  setInsets(fit: Insets, shift: Insets, instant = false) {
    this.fitIns = fit;
    this.offTo = { x: (shift.r - shift.l) / 2, y: (shift.b - shift.t) / 2 };
    if (instant) this.off = { ...this.offTo };
    this.refit();
    this.refreshProjection();
  }

  /** reaplică proiecția (după o randare care a schimbat temporar raportul, ex. ecranul împărțit) */
  refreshProjection(withOffset = true) {
    this.camera.aspect = this.vw / Math.max(1, this.vh);
    const { x, y } = this.off;
    if (!withOffset || (Math.abs(x) < 0.5 && Math.abs(y) < 0.5)) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.vw, this.vh, x, y, this.vw, this.vh);
    this.camera.updateProjectionMatrix();
  }

  /** distanța la care festivalul încape într-un dreptunghi de sw × sh px (vedere 3D cu orientarea hărții, nerotită) */
  fitDistance(sw: number, sh: number) {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // incinta are ≈ 530 m pe axa lungă: semi-lățimea 300 m lasă o margine mică în fiecare jumătate
    return Math.max(300 / ((t * sw) / sh), FIT.land3d[1] / t);
  }

  private refit() {
    const f = this.fitIns;
    const sw = Math.max(80, this.vw - f.l - f.r), sh = Math.max(80, this.vh - f.t - f.b);
    const portrait = sw / sh < 0.9;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = ([hw, hh]: readonly number[]) => Math.max(hw / ((t * sw) / this.vh), hh / ((t * sh) / this.vh));
    this.home3d.distance = dist(portrait ? FIT.port3d : FIT.land3d);
    this.homeMap.distance = dist(portrait ? FIT.portMap : FIT.landMap);
    this.home3d.azimuth = this.homeMap.azimuth = MAP_AZIMUTH + (portrait ? Math.PI / 2 : 0);
    this.controls.maxDistance = Math.max(2600, this.homeMap.distance * 1.4);
    if (!this.touched && !this.tween) this.apply(this.mode === 'map' ? this.homeMap : this.home3d);
  }

  /** vederea curentă, în coordonate sferice față de țintă */
  current(): View {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    return { target: this.controls.target.clone(), distance: sph.radius, polar: sph.phi, azimuth: sph.theta };
  }

  apply(v: View) {
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(v.distance, Math.max(0.0001, v.polar), v.azimuth));
    this.controls.target.copy(v.target);
    this.camera.position.copy(v.target).add(off);
    this.camera.lookAt(v.target);
    this.controls.update();
  }

  /**
   * Intrarea cinematică (doar decor): camera pornește de sus și de departe și coboară spre vederea de pornire.
   * Nu marchează camera ca „atinsă”: la final, vederea de pornire rămâne cea calculată după ecran.
   */
  intro(dur = 3.4) {
    const h = this.mode === 'map' ? this.homeMap : this.home3d;
    this.apply({ target: h.target.clone().add(new THREE.Vector3(-60, 0, 40)), distance: h.distance * 2.3, polar: this.mode === 'map' ? 0.0001 : 0.32, azimuth: h.azimuth - 1.05 });
    this.go(h, dur, false);
  }

  flyTo(to: Partial<View>, dur = 1.2, reducedMotion = false) {
    this.touched = true;
    this.go(to, dur, reducedMotion);
  }

  private go(to: Partial<View>, dur: number, reducedMotion: boolean) {
    const from = this.current();
    const full: View = { target: to.target ?? from.target, distance: to.distance ?? from.distance, polar: to.polar ?? from.polar, azimuth: to.azimuth ?? from.azimuth };
    // drumul cel mai scurt pe azimut
    let dAz = full.azimuth - from.azimuth;
    while (dAz > Math.PI) dAz -= 2 * Math.PI;
    while (dAz < -Math.PI) dAz += 2 * Math.PI;
    full.azimuth = from.azimuth + dAz;
    if (reducedMotion || dur <= 0) { this.tween = null; this.apply(full); return; }
    this.tween = { from, to: full, t: 0, dur };
  }

  get animating() { return !!this.tween; }

  /** modul vederii orbitale ('map' = de sus, '3d' = oblic); scena își alege aspectul după el */
  get viewMode(): Mode { return this.mode; }

  setMode(mode: Mode, reducedMotion: boolean) {
    this.mode = mode;
    if (mode === 'map') {
      this.controls.enableRotate = false;
      this.controls.screenSpacePanning = true;
      const cur = this.current();
      this.go(this.touched ? { target: cur.target, distance: Math.max(cur.distance, 500), polar: 0.0001, azimuth: this.homeMap.azimuth } : this.homeMap, 1.0, reducedMotion);
    } else {
      this.controls.enableRotate = true;
      this.controls.screenSpacePanning = false;
      const cur = this.current();
      this.go(this.touched ? { target: cur.target, distance: cur.distance, polar: cur.polar < 0.2 ? this.home3d.polar : cur.polar } : this.home3d, 1.0, reducedMotion);
    }
  }

  reset(mode: Mode, reducedMotion: boolean) { this.touched = false; this.go(mode === 'map' ? this.homeMap : this.home3d, 1.2, reducedMotion); }

  /** întoarce true dacă s-a mișcat (pentru randare la cerere) */
  update(dt: number): boolean {
    let moved = false;
    if (this.off.x !== this.offTo.x || this.off.y !== this.offTo.y) {
      const k = Math.min(1, dt * 8);
      this.off.x += (this.offTo.x - this.off.x) * k; this.off.y += (this.offTo.y - this.off.y) * k;
      if (Math.abs(this.offTo.x - this.off.x) < 0.5 && Math.abs(this.offTo.y - this.off.y) < 0.5) this.off = { ...this.offTo };
      this.refreshProjection(); moved = true;
    }
    if (this.tween) {
      const tw = this.tween; tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = ease(tw.t);
      this.apply({
        target: tw.from.target.clone().lerp(tw.to.target, k),
        distance: tw.from.distance + (tw.to.distance - tw.from.distance) * k,
        polar: tw.from.polar + (tw.to.polar - tw.from.polar) * k,
        azimuth: tw.from.azimuth + (tw.to.azimuth - tw.from.azimuth) * k,
      });
      if (tw.t >= 1) {
        this.tween = null;
        // vederea de pornire poate să se fi schimbat între timp (panouri, rotirea ecranului): o reluăm exact
        if (!this.touched) this.apply(this.mode === 'map' ? this.homeMap : this.home3d);
      }
      this.fitClip();
      return true;
    }
    const r = this.controls.update() || moved;
    this.fitClip();
    return r;
  }

  /**
   * Planul apropiat urmează distanța camerei: precizia adâncimii scade cu (distanță / near)², iar straturile plate ale
   * terenului (la câțiva cm unul de altul) se luptau la distanță (dungi negre pe mare). near = 3% din distanța la țintă.
   */
  private fitClip() {
    const d = this.camera.position.distanceTo(this.controls.target);
    const near = THREE.MathUtils.clamp(d * 0.03, 1, 60);
    if (Math.abs(near - this.camera.near) / near > 0.1) { this.camera.near = near; this.refreshProjection(); }
  }

  resize(w: number, h: number) { this.vw = Math.max(1, w); this.vh = Math.max(1, h); this.refit(); this.refreshProjection(); }
  dispose() { this.controls.dispose(); }
}
