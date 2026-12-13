/**
 * AR pe masă FĂRĂ marker (Android, WebXR „immersive-ar” cu ARCore): telefonul găsește suprafața mesei (hit-test),
 * utilizatorul atinge ecranul și festivalul apare pe masă, cam 0,8 m lățime. Aceeași scenă, același timeline, aceeași
 * variantă și aceleași straturi ca în 3D și în AR-ul cu planșă.
 *
 * Scara: lumea rămâne în metri de festival, iar transformarea scenei rămâne identitatea. În loc să micșorăm scena de
 * ~1000 de ori, mutăm camera XR în sistemul machetei: matricea ei devine G⁻¹·X·S(s), unde X = poziția reală a
 * telefonului (spațiul „local”, metri), G = machetă → masă (poziție, rotație, scară s). Imaginea e identică cu cea a
 * unei scene micșorate, dar spațiul vederii rămâne în metri de festival, ca în AR-ul cu planșă: planele de decupare ale
 * machetei, grila, frontul de dezvăluire, mărimea particulelor și a pinilor rămân corecte fără modificări. Adâncimea
 * (near/far) se rescrie în aceleași unități.
 *
 * Cadrele vin din bucla sesiunii XR (renderer.setAnimationLoop); bucla proprie a aplicației e oprită cât timp sesiunea
 * e activă. Randare directă (fără bloom), fără umbre, fără cer; etichetele DOM ascunse (nu se văd peste cameră).
 * Nimic nu se înregistrează și nu se trimite: imaginea camerei o compune browserul, aplicația nu o primește.
 */
import * as THREE from 'three';
import type { FlowVision } from '../integration/FlowVision';
import type { M2 } from '../core/types';
import { stepClock } from '../core/timeline';
import { STYLE } from '../rendering/style';
import { h, Listeners } from '../ui/dom';
import { BOARD_PHI0 } from './marker-board';
import './xr-table.css';

// ------------------------------------------------------------------ calcule pure (testate în tests/xr-table.test.ts)

/** lățimea implicită a machetei pe masă (m) */
export const TABLE_SPAN_M = 0.8;
/** limitele scării alese cu două degete, față de scara implicită */
export const SCALE_MIN = 0.3, SCALE_MAX = 3;
/** marginea soclului în jurul incintei (m de festival), aceeași ca în scene.setAR */
export const PLINTH_MARGIN = 14;
/** grosimea soclului (m de festival): macheta se ridică atât, ca soclul să stea pe masă, nu în ea */
export const PLINTH_LIFT = 6.02;

export const clampScale = (k: number) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, k));

/** dreptunghiul machetei în orientarea φ (aceeași construcție ca soclul din scene.setAR); coordonate de lume (x, z) */
export interface VenueFrame {
  phi: number;
  /** centrul dreptunghiului (lume) = punctul care se așază pe locul atins */
  cx: number; cz: number;
  /** soclul cu margine: lățimea pe axa (cos φ, 0, sin φ), adâncimea pe axa (−sin φ, 0, cos φ) */
  w: number; d: number;
  /** cea mai mare latură a incintei (fără margine), în metri de festival */
  span: number;
}

export function venueFrame(outline: readonly M2[], phi = BOARD_PHI0, margin = PLINTH_MARGIN): VenueFrame {
  const c = Math.cos(phi), sn = Math.sin(phi);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [E, N] of outline) {
    const x = E * c - N * sn, z = -E * sn - N * c;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  return { phi, cx: mx * c - mz * sn, cz: mx * sn + mz * c, w: x1 - x0 + 2 * margin, d: z1 - z0 + 2 * margin, span: Math.max(x1 - x0, z1 - z0) };
}

/** scara implicită (m reali pe m de festival): incinta ≈ 0,8 m pe latura mare (≈ 1/900) */
export const defaultScale = (span: number, target = TABLE_SPAN_M) => target / Math.max(1, span);

/**
 * Rotația în jurul verticalei care întoarce „josul” planșei (latura de jos a hărții, aproximativ sudul) spre
 * utilizator, ca harta să se citească drept, ca pe foaie. R_y(ψ) adaugă ψ la atan2(x, z) al oricărei direcții.
 */
export function facingYaw(cam: { x: number; z: number }, at: { x: number; z: number }, phi = BOARD_PHI0): number {
  return Math.atan2(cam.x - at.x, cam.z - at.z) + phi;
}

export interface Placement { pos: THREE.Vector3; yaw: number; k: number }
export interface PlacementBase { s0: number; ax: number; az: number; lift: number }

/** machetă (m de festival) → masă (m reali, spațiul XR): G = T(pos)·R_y(yaw)·S(s0·k)·T(−ancoră, +ridicare) */
export function placementMatrix(p: Placement, b: PlacementBase, out = new THREE.Matrix4()): THREE.Matrix4 {
  const s = b.s0 * p.k;
  out.makeRotationY(p.yaw).scale(_v.set(s, s, s)).setPosition(p.pos);
  return out.multiply(_m.makeTranslation(-b.ax, b.lift, -b.az));
}

/**
 * Camera XR mutată în sistemul machetei: G⁻¹·X·S(s). Rezultatul e rigid (fără scară), cu translația în metri de
 * festival, iar spațiul vederii e cel real înmulțit cu 1/s: proiecția pe ecran (x/z, y/z) rămâne aceeași.
 */
export function modelCameraMatrix(Ginv: THREE.Matrix4, X: THREE.Matrix4, s: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.copy(Ginv).multiply(X).scale(_v.set(s, s, s));
}

/** rescrie adâncimea unei proiecții perspective (WebGL, coloane) pentru near/far dați; x și y rămân neatinse */
export function setDepthRange(P: THREE.Matrix4, near: number, far: number): THREE.Matrix4 {
  const e = P.elements;
  e[10] = -(far + near) / (far - near);
  e[14] = (-2 * far * near) / (far - near);
  return P;
}

/** suprafață orientată în sus (masă, podea), nu perete: axa y a poziției de hit-test (coloana 1) e aproape verticală */
export const isUpwardSurface = (m: ArrayLike<number>) => m[5] > 0.8;

export interface TwoFinger { d: number; a: number }
export const twoFinger = (p: { x: number; y: number }, q: { x: number; y: number }): TwoFinger => ({ d: Math.hypot(q.x - p.x, q.y - p.y), a: Math.atan2(q.y - p.y, q.x - p.x) });

/**
 * Ciupire = scară (limitată la 0,3–3× din cea implicită), răsucire cu două degete = rotație. Unghiul de pe ecran
 * crește în sensul acelor de ceasornic (y în jos); văzută de sus, aceeași răsucire scade unghiul în jurul lui +y.
 */
export function pinchTwist(start: TwoFinger, now: TwoFinger, k0: number, yaw0: number): { k: number; yaw: number } {
  const k = start.d > 8 && now.d > 0 ? clampScale(k0 * (now.d / start.d)) : k0;
  let da = now.a - start.a;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  return { k, yaw: yaw0 - da };
}

/** intersecția unei raze cu planul orizontal y = h (doar în față și în jos, cel mult 20 m); null dacă nu-l atinge */
export function rayToPlaneY(o: THREE.Vector3, d: THREE.Vector3, hY: number, out = new THREE.Vector3()): THREE.Vector3 | null {
  if (d.y > -1e-4) return null;
  const t = (hY - o.y) / d.y;
  if (!(t > 0) || t > 20) return null;
  return out.copy(o).addScaledVector(d, t);
}

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

// ------------------------------------------------------------------ suport și erori

type XRNavigator = Navigator & { xr?: XRSystem };

/** true dacă browserul poate porni o sesiune WebXR „immersive-ar” (Chrome pe Android cu ARCore); false la orice eroare */
export async function xrTableSupported(): Promise<boolean> {
  try {
    const xr = (navigator as XRNavigator).xr;
    if (!xr || !window.isSecureContext) return false;
    return await xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

const MSG = {
  noXR: 'Browserul nu are WebXR. AR pe masă (fără planșă) merge în Chrome pe Android, cu serviciile Google Play pentru AR. Poți folosi planșa-marker A4.',
  insecure: 'AR pe masă cere o conexiune securizată (HTTPS sau localhost). Deschide aplicația prin adresa HTTPS.',
  unsupported: 'Telefonul sau browserul nu suportă AR pe masă (WebXR „immersive-ar”, ARCore). Poți folosi planșa-marker A4.',
  denied: 'Accesul la AR a fost refuzat. Permite camera pentru acest site (și „Realitate augmentată”, dacă apare) și încearcă din nou.',
  gesture: 'AR pe masă trebuie pornit direct dintr-o atingere pe buton. Apasă din nou butonul.',
  busy: 'Există deja o sesiune AR deschisă. Închide-o și încearcă din nou.',
  notReady: 'Modelul 3D nu s-a încărcat încă. Încearcă din nou peste câteva secunde.',
} as const;

function sessionError(e: unknown): Error {
  const name = (e as { name?: string })?.name ?? '';
  const raw = (e as Error)?.message ?? String(e);
  const msg = name === 'NotSupportedError' ? MSG.unsupported
    : (name === 'NotAllowedError' || name === 'SecurityError') && /activation|gesture/i.test(raw) ? MSG.gesture
    : name === 'NotAllowedError' ? MSG.denied
      : name === 'SecurityError' ? MSG.gesture
        : name === 'InvalidStateError' ? MSG.busy
          : `AR pe masă nu a putut porni: ${raw || 'eroare necunoscută'}. Poți folosi planșa-marker A4.`;
  const err = new Error(msg);
  (err as Error & { cause?: unknown }).cause = e;
  return err;
}

/**
 * three.js r187 alege stratul de proiecție (WebXR Layers) doar după existența lui
 * `XRWebGLBinding.prototype.createProjectionLayer`, dar specificația cere ca funcția „layers” să fie activă în
 * sesiune (nu o cerem). Dacă browserul o expune fără s-o fi activat, ascundem funcția de detecția lui three.js cât
 * durează `setSession`, ca să folosească stratul clasic XRWebGLLayer (cel pe care îl folosesc telefoanele cu ARCore).
 */
async function setSessionWithoutLayers(r: THREE.WebGLRenderer, session: XRSession) {
  type Ctor = new (s: XRSession, gl: WebGLRenderingContext | WebGL2RenderingContext) => object;
  const g = globalThis as unknown as { XRWebGLBinding?: Ctor };
  const Real = g.XRWebGLBinding;
  const layersOn = session.enabledFeatures?.includes('layers') ?? false;
  if (!Real || layersOn || !('createProjectionLayer' in Real.prototype)) { await r.xr.setSession(session); return; }
  // același constructor (adâncime, imaginea camerei), fără createProjectionLayer pe prototip
  const Shim = function (this: unknown, s: XRSession, gl: WebGLRenderingContext | WebGL2RenderingContext) { return new Real(s, gl); } as unknown as Ctor;
  Shim.prototype = Object.create(Object.prototype);
  g.XRWebGLBinding = Shim;
  try { await r.xr.setSession(session); } finally { g.XRWebGLBinding = Real; }
}

// ------------------------------------------------------------------ sesiunea

type XRState = 'idle' | 'starting' | 'searching' | 'placed';
type Hint = 'starting' | 'move' | 'tap' | 'lost' | 'gestures' | null;

const HINTS: Record<Exclude<Hint, null>, string> = {
  starting: 'Se pornește AR pe masă…',
  move: 'Mișcă încet telefonul deasupra mesei…',
  tap: 'Atinge ecranul ca să pui festivalul pe masă',
  lost: 'Urmărirea s-a pierdut: mișcă încet telefonul, cu masa în cadru',
  gestures: 'Două degete: mărește sau rotește · un deget: mută',
};

/** cât stă afișat ajutorul pentru gesturi după așezare (ms) */
const GESTURE_HINT_MS = 5000;

export class XRTableSession {
  /** apelat o singură dată când o sesiune acordată de telefon se încheie (Ieși, butonul Înapoi, sistemul sau o eroare) */
  onEnd?: () => void;

  private session: XRSession | null = null;
  private _active = false;
  private state: XRState = 'idle';
  private stateAt = 0;
  private finished = true;
  private endNotified = true;
  private cancelled = false;
  private failure: string | null = null;
  /** eroare în timpul sesiunii (nu la pornire, unde mesajul vine ca excepție): se arată după ieșire */
  private toastOnEnd = false;
  private ls = new Listeners();
  private unsubStore: (() => void) | null = null;

  // interfața (rădăcina „dom-overlay”)
  private overlay: HTMLElement;
  private hintEl: HTMLElement;
  private bar: HTMLElement;
  private playBtn: HTMLButtonElement;
  private abBtn: HTMLButtonElement;
  private moveBtn: HTMLButtonElement;
  private clockEl: HTMLElement;
  private hint: Hint = null;
  private gestureHintUntil = 0;

  // camere și poziționare
  /** camera „utilizator” dată lui WebXRManager; near/far în metri reali (merg la sistem), restul în metri de festival */
  private cam = new THREE.PerspectiveCamera(60, 1, 0.01, 100);
  private frameInfo: VenueFrame | null = null;
  private base: PlacementBase = { s0: 1 / 900, ax: 0, az: 0, lift: PLINTH_LIFT };
  private pl: Placement = { pos: new THREE.Vector3(), yaw: 0, k: 1 };
  private G = new THREE.Matrix4();
  private Ginv = new THREE.Matrix4();
  /** poziția reală a primei vederi și inversa proiecției ei (pentru tragerea cu un deget) */
  private realView = new THREE.Matrix4();
  private realProjInv = new THREE.Matrix4();
  private viewerPos = new THREE.Vector3();
  private tracking = true;
  private lastTime = 0;

  // hit-test și ancoră
  private viewerSpace: XRReferenceSpace | null = null;
  private hitSource: XRHitTestSource | null = null;
  private hit = { ok: false, m: new THREE.Matrix4(), pos: new THREE.Vector3(), at: 0 };
  private anchor: XRAnchor | null = null;
  private anchorRef: THREE.Vector3 | null = null;
  private wantAnchor = false;
  private placeGen = 0;

  // reticulul (scena lui proprie, desenată doar cât timp se caută masa)
  private reticleScene = new THREE.Scene();
  private reticle = new THREE.Group();
  private footprint: THREE.Mesh | null = null;
  private disposables: { dispose(): void }[] = [];

  private growT = -1;
  private saved: { castShadow: boolean; controls: boolean; pixelRatio: number } | null = null;

  // gesturi
  private pointers = new Map<number, { x: number; y: number }>();
  private tap: { id: number; x: number; y: number; t: number } | null = null;
  private pinch: { tf: TwoFinger; k0: number; yaw0: number } | null = null;
  private drag: { start: THREE.Vector3; pos0: THREE.Vector3 } | null = null;
  private tmpA = new THREE.Vector3(); private tmpB = new THREE.Vector3(); private tmpC = new THREE.Vector3();

  constructor(private fv: FlowVision) {
    this.hintEl = h('div', { class: 'fv-xr-hint fv-glass', role: 'status', 'aria-live': 'polite' });
    const btn = (label: string, title: string, on: () => void, extra = '') => h('button', { class: `fv-btn${extra}`, type: 'button', title, onClick: on }, label) as HTMLButtonElement;
    this.playBtn = btn('▶ Pornește', 'Pornește sau oprește derularea timpului', () => this.fv.timeline?.toggle());
    this.abBtn = btn('B · cu FLOW', 'Schimbă varianta (A fără FLOW, B cu FLOW)', () => this.fv.setVariant(this.fv.state.variant === 'B' ? 'A' : 'B'));
    this.moveBtn = btn('Mută', 'Alege din nou locul de pe masă', () => this.replace());
    this.clockEl = h('span', { class: 'fv-xr-clock', 'aria-label': 'Ora din simulare' });
    this.bar = h('div', { class: 'fv-xr-bar fv-glass', role: 'toolbar', 'aria-label': 'AR pe masă' },
      this.playBtn, this.clockEl, this.abBtn, this.moveBtn,
      btn('✕ Ieși', 'Închide AR pe masă și revino la 3D', () => void this.end(), ' fv-btn-primary'));
    this.overlay = h('div', { class: 'fv-xr', 'data-s': 'idle' }, this.hintEl, this.bar);
    this.buildReticle();
    this.setState('idle');
  }

  get active(): boolean { return this._active; }

  /** starea curentă (diagnostic și teste; doar citire) */
  get info() {
    return {
      state: this.state, active: this._active, tracking: this.tracking, hit: this.hit.ok,
      k: this.pl.k, scale: this.base.s0 * this.pl.k, yaw: this.pl.yaw, pos: this.pl.pos.toArray(),
      domOverlay: this.session?.domOverlayState?.type ?? null, lastError: this.failure,
    };
  }

  // ------------------------------------------------------------------ ciclu de viață
  /**
   * Pornește sesiunea. Trebuie apelată direct dintr-o atingere (gest al utilizatorului). Aruncă o eroare cu mesaj în
   * română dacă AR pe masă nu poate porni (fără WebXR, fără ARCore, permisiune refuzată); atunci aplicația rămâne
   * neschimbată, iar apelantul poate oferi AR-ul cu planșă.
   */
  async start(): Promise<void> {
    if (this._active || this.state === 'starting') return;
    const fv = this.fv;
    if (!fv.scene || !fv.geo || !fv.timeline) throw new Error(MSG.notReady);
    const xr = (navigator as XRNavigator).xr;
    if (!window.isSecureContext) throw new Error(MSG.insecure);
    if (!xr) throw new Error(MSG.noXR);
    this.cancelled = false; this.failure = null;
    this.setState('starting');
    this.mountOverlay();
    let session: XRSession;
    try {
      // fără alte așteptări înainte: cererea trebuie să rămână legată de atingerea utilizatorului
      session = await xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay', 'anchors', 'light-estimation'],
        domOverlay: { root: this.overlay },
      });
    } catch (e) {
      this.unmountOverlay();
      this.setState('idle');
      throw sessionError(e);
    }
    if (this.cancelled) { this.unmountOverlay(); this.setState('idle'); void session.end().catch(() => undefined); return; }
    this.session = session;
    this._active = true;
    this.finished = false;
    this.endNotified = false;
    try {
      await this.begin(session);
    } catch (e) {
      const err = new Error(`AR pe masă nu a putut porni: ${(e as Error)?.message ?? String(e)}. Poți folosi planșa-marker A4.`);
      (err as Error & { cause?: unknown }).cause = e;
      this.failure = err.message;
      await this.end();
      throw err;
    }
  }

  /** încheie sesiunea și readuce aplicația în 3D (idempotent) */
  async end(): Promise<void> {
    if (this.state === 'starting' && !this.session) { this.cancelled = true; return; }
    const s = this.session;
    if (s && !this.finished) {
      try { await s.end(); } catch { /* sesiunea era deja încheiată */ }
    }
    // de obicei finish() a rulat deja, din evenimentul „sessionend” al randorului
    this.finish();
  }

  /** eliberează tot, sincron (ex. la demontarea componentei) */
  dispose() {
    this.cancelled = true;
    const s = this.session, r = this.fv.scene?.renderer;
    if (s && !this.finished) {
      // după ce three.js termină propria curățenie, oprim și bucla lui de rezervă (window.requestAnimationFrame)
      void s.end().catch(() => undefined).finally(() => { if (r && !r.xr.isPresenting) r.setAnimationLoop(null); });
    }
    this.finish();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }

  private async begin(session: XRSession) {
    const fv = this.fv, sc = fv.scene, r = sc.renderer;
    // încheierea (Ieși, butonul Înapoi, sistemul): three.js își face întâi curățenia, apoi emite „sessionend”
    const onXREnd = () => this.finish();
    r.xr.addEventListener('sessionend', onXREnd);
    this.ls.add(() => r.xr.removeEventListener('sessionend', onXREnd));
    // rezervă: dacă three.js n-a apucat să preia sesiunea, „sessionend” nu vine; curățăm după evenimentul sesiunii
    this.ls.on(session, 'end', () => { setTimeout(() => this.finish(), 0); });
    this.ls.on(session, 'select', () => { if (performance.now() - this.stateAt > 350) this.place(); });

    // AR-ul cu planșă (dacă ecranul lui e deschis) se închide: o singură cameră, un singur mod AR
    if (fv.state.mode === 'ar') fv.exitAR();
    if (this.finished) return;
    fv.store.set({ mode: 'ar' });
    fv.options.onModeChanged?.('ar');
    this.unsubStore = fv.store.subscribe((c) => {
      if (c.keys.includes('mode') && c.state.mode !== 'ar' && this._active) { void this.end(); return; }
      this.syncBar();
    });

    // macheta: dreptunghiul, scara implicită, ancora
    const vf = this.frameInfo ?? (this.frameInfo = venueFrame(fv.geo.outline.pts, BOARD_PHI0));
    this.base = { s0: defaultScale(vf.span), ax: vf.cx, az: vf.cz, lift: PLINTH_LIFT };
    this.pl.k = 1; this.pl.yaw = 0; this.pl.pos.set(0, 0, 0);
    this.ensureFootprint(vf);

    // scena în aspectul AR (fără cer, ceață și fundal; soclu și decupare), fără umbre, randată direct
    this.saved = { castShadow: sc.lights.moon.castShadow, controls: sc.rig.controls.enabled, pixelRatio: r.getPixelRatio() };
    sc.lights.moon.castShadow = false;
    sc.rig.controls.enabled = false;
    sc.setAR(true, BOARD_PHI0);
    sc.arCamera = this.cam;
    this.growT = -1; sc.setGrow(1);
    fv.setExternalLoop(true);

    // WebXR: spațiul „local” (originea = telefonul la pornire, y în sus după gravitație)
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local');
    const dpr = window.devicePixelRatio || 1;
    r.xr.setFramebufferScaleFactor(Math.min(1, Math.max(0.4, sc.quality.maxPixelRatio / dpr)));
    r.xr.cameraAutoUpdate = false;
    this.lastTime = 0;
    // bucla se setează înainte de sesiune: three.js oprește bucla ferestrei la „sessionstart” și o folosește pe a sesiunii
    r.setAnimationLoop(this.onXRFrame);
    fv.root.classList.add('fv-xr-live');
    await setSessionWithoutLayers(r, session);
    if (this.finished) return;

    // hit-test din centrul ecranului (raza de vizare a telefonului)
    this.viewerSpace = await session.requestReferenceSpace('viewer');
    if (this.finished) return;
    const src = await session.requestHitTestSource?.({ space: this.viewerSpace });
    if (this.finished) { src?.cancel(); return; }
    if (!src) throw new Error('detecția suprafețelor (hit-test) nu e disponibilă');
    this.hitSource = src;
    this.bindGestures();
    this.setState('searching');
    this.syncBar();
  }

  /** readuce aplicația exact cum era (idempotent); apelează onEnd o singură dată */
  private finish() {
    if (this.finished) return;
    this.finished = true;
    const fv = this.fv, sc = fv.scene, r = sc?.renderer;
    this._active = false;
    this.ls.clear();
    this.unsubStore?.(); this.unsubStore = null;
    try { this.hitSource?.cancel(); } catch { /* sursa era deja oprită */ }
    this.hitSource = null; this.viewerSpace = null;
    this.dropAnchor();
    this.wantAnchor = false;
    if (r) {
      r.setAnimationLoop(null);
      r.xr.cameraAutoUpdate = true;
      r.xr.enabled = false;
    }
    if (sc) {
      sc.arCamera = null;
      this.growT = -1; sc.setGrow(1);
      sc.setAR(false);
      if (this.saved) {
        sc.lights.moon.castShadow = this.saved.castShadow;
        sc.rig.controls.enabled = this.saved.controls;
        if (r && r.getPixelRatio() !== this.saved.pixelRatio) r.setPixelRatio(this.saved.pixelRatio);
      }
    }
    this.saved = null;
    this.pointers.clear(); this.tap = null; this.pinch = null; this.drag = null;
    fv.root.classList.remove('fv-xr-live');
    this.unmountOverlay();
    this.session = null;
    this.setState('idle');
    fv.setExternalLoop(false);
    if (fv.state.mode === 'ar') void fv.setMode('3d');
    else fv.resize_();
    if (this.toastOnEnd && this.failure) fv.toast(this.failure, 6000);
    this.toastOnEnd = false;
    if (!this.endNotified) {
      this.endNotified = true;
      try { this.onEnd?.(); } catch (e) { console.error('[FLOW Vision] XR onEnd', e); }
    }
  }

  // ------------------------------------------------------------------ cadrul XR
  private onXRFrame = (time: number, frame?: XRFrame) => {
    // bucla ferestrei (înainte de „sessionstart”) apelează fără cadru XR: nimic de desenat
    if (!frame || this.finished || !this.session || frame.session !== this.session) return;
    try {
      this.step(time, frame);
    } catch (e) {
      console.error('[FLOW Vision] XR', e);
      this.failure = `AR pe masă s-a oprit din cauza unei erori: ${(e as Error)?.message ?? String(e)}`;
      this.toastOnEnd = true; // mesajul apare după ieșire (peste cameră, interfața aplicației nu se vede)
      void this.end();
    }
  };

  private step(time: number, frame: XRFrame) {
    const dt = this.lastTime ? Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000)) : 1 / 60;
    this.lastTime = time;
    const sc = this.fv.scene, r = sc.renderer;
    const ref = r.xr.getReferenceSpace();
    if (!ref) return;
    const pose = frame.getViewerPose(ref);
    if (!pose) { this.tracking = false; this.renderHint(); return; } // fără poziție: compozitorul arată doar camera
    this.tracking = true;
    const vp = pose.transform.position;
    this.viewerPos.set(vp.x, vp.y, vp.z);

    this.readHit(frame, ref, time);
    if (this.state === 'placed') this.followAnchor(frame, ref);
    else if (this.hit.ok) {
      // cât timp se caută: macheta (ascunsă) urmează reticulul, întoarsă spre utilizator
      this.pl.pos.copy(this.hit.pos);
      this.pl.yaw = facingYaw(this.viewerPos, this.hit.pos);
    }

    // camera: întâi pozițiile reale (three.js), apoi mutarea în sistemul machetei
    r.xr.updateCamera(this.cam);
    const xrCam = r.xr.getCamera();
    this.realView.copy(xrCam.matrix);
    this.realProjInv.copy(xrCam.projectionMatrix).invert();
    this.toModelFrame(xrCam);

    if (this.state === 'placed') {
      this.stepGrow(dt);
      this.fv.xrFrame(dt);
    } else {
      this.drawReticle(time);
    }
    this.renderHint();
  }

  private readHit(frame: XRFrame, ref: XRReferenceSpace, time: number) {
    if (!this.hitSource) { this.hit.ok = false; return; }
    const results = frame.getHitTestResults(this.hitSource);
    for (const res of results) {
      const p = res.getPose(ref);
      if (!p || !isUpwardSurface(p.transform.matrix)) continue;
      this.hit.m.fromArray(p.transform.matrix);
      this.hit.pos.setFromMatrixPosition(this.hit.m);
      this.hit.ok = true; this.hit.at = time;
      return;
    }
    // o scurtă toleranță: reticulul nu clipește când ARCore pierde planul un cadru-două
    if (time - this.hit.at > 300) this.hit.ok = false;
  }

  /** ancora ARCore (dacă există) corectează poziția mesei pe măsură ce telefonul o înțelege mai bine */
  private followAnchor(frame: XRFrame, ref: XRReferenceSpace) {
    if (this.wantAnchor && frame.createAnchor && typeof XRRigidTransform !== 'undefined') {
      this.wantAnchor = false;
      const gen = this.placeGen, p = this.pl.pos;
      frame.createAnchor(new XRRigidTransform({ x: p.x, y: p.y, z: p.z }), ref)?.then((a) => {
        if (gen !== this.placeGen || this.finished) { a.delete(); return; }
        this.anchor = a; this.anchorRef = null;
      }).catch(() => undefined);
    }
    const a = this.anchor;
    if (!a || (frame.trackedAnchors && !frame.trackedAnchors.has(a))) return;
    const ap = frame.getPose(a.anchorSpace, ref);
    if (!ap) return;
    const q = this.tmpA.set(ap.transform.position.x, ap.transform.position.y, ap.transform.position.z);
    if (this.anchorRef) this.pl.pos.add(this.tmpB.subVectors(q, this.anchorRef));
    (this.anchorRef ??= new THREE.Vector3()).copy(q);
  }

  private dropAnchor() {
    this.placeGen++;
    try { this.anchor?.delete(); } catch { /* ancora era deja ștearsă */ }
    this.anchor = null; this.anchorRef = null;
  }

  /** camerele XR (cea combinată și vederile ei) trec în metri de festival; la fel camera „utilizator” */
  private toModelFrame(xrCam: THREE.ArrayCamera) {
    const s = this.base.s0 * this.pl.k;
    placementMatrix(this.pl, this.base, this.G);
    this.Ginv.copy(this.G).invert();
    // adâncimea: 2 cm … 60 m reali, exprimați în metri de festival
    const near = 0.02 / s, far = 60 / s;
    modelCameraMatrix(this.Ginv, xrCam.matrix, s, xrCam.matrixWorld);
    xrCam.matrixWorldInverse.copy(xrCam.matrixWorld).invert();
    for (const c of xrCam.cameras) {
      modelCameraMatrix(this.Ginv, c.matrix, s, c.matrixWorld);
      c.matrixWorldInverse.copy(c.matrixWorld).invert();
      setDepthRange(c.projectionMatrix, near, far);
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    }
    if (xrCam.cameras[0]) {
      xrCam.projectionMatrix.copy(xrCam.cameras[0].projectionMatrix);
      xrCam.projectionMatrixInverse.copy(xrCam.cameras[0].projectionMatrixInverse);
    }
    const cam = this.cam;
    cam.matrix.copy(xrCam.matrixWorld);
    cam.matrix.decompose(cam.position, cam.quaternion, cam.scale);
    cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(xrCam.projectionMatrix);
    cam.projectionMatrixInverse.copy(xrCam.projectionMatrixInverse);
  }

  /** apariția machetei: crește din masă, cu un front de scanare (ca în AR-ul cu planșă) */
  private stepGrow(dt: number) {
    if (this.growT < 0) return;
    const sc = this.fv.scene;
    this.growT = Math.min(1, this.growT + dt / 1.25);
    const k = this.growT, c1 = 1.70158, c3 = c1 + 1;
    const back = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); // ușoară depășire la final
    sc.setGrow(Math.min(1.06, back));
    sc.atmosphere.setReveal(k < 1 ? k : -1);
    if (k >= 1) { this.growT = -1; sc.setGrow(1); }
  }

  // ------------------------------------------------------------------ reticulul
  private buildReticle() {
    const col = new THREE.Color(STYLE.flow);
    const ringG = new THREE.RingGeometry(0.034, 0.043, 48); ringG.rotateX(-Math.PI / 2);
    const dotG = new THREE.CircleGeometry(0.005, 20); dotG.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringG, mat), dot = new THREE.Mesh(dotG, mat);
    ring.renderOrder = dot.renderOrder = 2;
    this.reticle.add(ring, dot);
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.reticleScene.add(this.reticle);
    this.disposables.push(ringG, dotG, mat);
  }

  /** conturul soclului (cât va ocupa macheta pe masă), în metri de festival, la nivelul mesei */
  private ensureFootprint(vf: VenueFrame) {
    if (this.footprint) return;
    const hw = vf.w / 2 - 2, hd = vf.d / 2 - 2, bw = 0.004 / this.base.s0; // ~4 mm pe masă
    const outer = new THREE.Shape([new THREE.Vector2(-hw, -hd), new THREE.Vector2(hw, -hd), new THREE.Vector2(hw, hd), new THREE.Vector2(-hw, hd)]);
    outer.holes.push(new THREE.Path([new THREE.Vector2(-hw + bw, -hd + bw), new THREE.Vector2(-hw + bw, hd - bw), new THREE.Vector2(hw - bw, hd - bw), new THREE.Vector2(hw - bw, -hd + bw)]));
    const g = new THREE.ShapeGeometry(outer); g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: STYLE.flow, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.rotation.y = -vf.phi;
    mesh.position.set(vf.cx, -PLINTH_LIFT + 0.3, vf.cz);
    mesh.renderOrder = 1; mesh.visible = false;
    this.footprint = mesh;
    this.reticleScene.add(mesh);
    this.disposables.push(g, m);
  }

  private drawReticle(time: number) {
    const r = this.fv.scene.renderer;
    const show = this.hit.ok && this.tracking;
    this.reticle.visible = show;
    if (this.footprint) this.footprint.visible = show;
    if (show) {
      // reticulul e în metri reali (poziția de hit-test); îl ducem în sistemul machetei: G⁻¹·H
      const pulse = this.fv.state.reducedMotion ? 1 : 1 + 0.06 * Math.sin(time / 260);
      this.reticle.matrix.copy(this.Ginv).multiply(this.hit.m).multiply(_m.makeScale(pulse, pulse, pulse));
      this.reticle.matrixWorldNeedsUpdate = true;
    }
    // planele de decupare ale machetei nu se aplică reticulului
    const planes = r.clippingPlanes;
    r.clippingPlanes = [];
    try { r.render(this.reticleScene, this.cam); } finally { r.clippingPlanes = planes; }
  }

  // ------------------------------------------------------------------ așezare
  private place(): boolean {
    if (this.state !== 'searching' || !this.hit.ok || !this.tracking) return false;
    const sc = this.fv.scene;
    this.pl.pos.copy(this.hit.pos);
    this.pl.yaw = facingYaw(this.viewerPos, this.hit.pos);
    this.dropAnchor();
    this.wantAnchor = true; // se creează în următorul cadru XR (ancorele cer un cadru activ)
    this.setState('placed');
    if (this.fv.state.reducedMotion) { this.growT = -1; sc.setGrow(1); sc.atmosphere.setReveal(-1); }
    else { this.growT = 0; sc.setGrow(0); sc.atmosphere.setReveal(0); }
    this.gestureHintUntil = performance.now() + GESTURE_HINT_MS;
    return true;
  }

  /** „Mută”: macheta se ascunde, reticulul revine; scara și rotația aleasă se păstrează la următoarea așezare */
  private replace() {
    if (this.state !== 'placed') return;
    this.dropAnchor();
    this.wantAnchor = false;
    this.growT = -1; this.fv.scene.setGrow(1); this.fv.scene.atmosphere.setReveal(-1);
    this.pinch = null; this.drag = null;
    this.setState('searching');
  }

  // ------------------------------------------------------------------ interfață
  private mountOverlay() {
    if (!this.overlay.isConnected) this.fv.root.append(this.overlay);
  }

  private unmountOverlay() { this.overlay.remove(); }

  private setState(s: XRState) {
    this.state = s;
    this.stateAt = performance.now();
    this.overlay.dataset.s = s;
    this.bar.hidden = s === 'idle' || s === 'starting';
    const placed = s === 'placed';
    this.moveBtn.disabled = !placed;
    this.playBtn.disabled = !placed;
    this.abBtn.disabled = !placed;
    this.renderHint();
  }

  private renderHint() {
    const now = performance.now();
    const want: Hint = this.state === 'starting' ? 'starting'
      : this.state === 'idle' ? null
        : !this.tracking ? 'lost'
          : this.state === 'searching' ? (this.hit.ok ? 'tap' : 'move')
            : now < this.gestureHintUntil ? 'gestures' : null;
    if (want === this.hint) return;
    this.hint = want;
    this.hintEl.hidden = !want;
    this.hintEl.textContent = want ? HINTS[want] : '';
    this.hintEl.dataset.h = want ?? '';
  }

  private syncBar() {
    const st = this.fv.state;
    this.playBtn.textContent = st.playing ? '❚❚ Pauză' : '▶ Pornește';
    this.playBtn.setAttribute('aria-pressed', String(st.playing));
    this.abBtn.textContent = st.variant === 'B' ? 'B · cu FLOW' : 'A · fără FLOW';
    this.clockEl.textContent = stepClock(st.step).label;
  }

  // ------------------------------------------------------------------ gesturi (pe stratul DOM)
  private bindGestures() {
    const el = this.overlay;
    // atingerile pe butoane nu devin „select” în sesiunea XR (altfel ar așeza macheta)
    this.ls.on(this.bar, 'beforexrselect', (e) => e.preventDefault());
    const onBar = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('.fv-xr-bar');
    this.ls.on(el, 'pointerdown', ((e: PointerEvent) => {
      if (onBar(e)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { el.setPointerCapture(e.pointerId); } catch { /* eveniment sintetic */ }
      this.tap = this.pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : null;
      this.resetGesture();
    }) as EventListener);
    this.ls.on(el, 'pointermove', ((e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX; p.y = e.clientY;
      if (this.state !== 'placed') return;
      if (this.pointers.size >= 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const r = pinchTwist(this.pinch.tf, twoFinger(a, b), this.pinch.k0, this.pinch.yaw0);
        this.pl.k = r.k; this.pl.yaw = r.yaw;
      } else if (this.pointers.size === 1 && this.drag) {
        if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) < 8) return;
        const q = this.screenToTable(e.clientX, e.clientY, this.tmpC);
        if (q) { this.pl.pos.x = this.drag.pos0.x + (q.x - this.drag.start.x); this.pl.pos.z = this.drag.pos0.z + (q.z - this.drag.start.z); }
      }
    }) as EventListener);
    const up = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      const t = this.tap;
      if (t && t.id === e.pointerId && e.type === 'pointerup' && performance.now() - t.t < 600 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 12) this.place();
      this.tap = null;
      this.resetGesture();
    };
    this.ls.on(el, 'pointerup', up as EventListener);
    this.ls.on(el, 'pointercancel', up as EventListener);
  }

  /** gestul pornește de la starea curentă de fiecare dată când se schimbă numărul de degete */
  private resetGesture() {
    this.pinch = null; this.drag = null;
    if (this.state !== 'placed') return;
    const pts = [...this.pointers.values()];
    if (pts.length >= 2) this.pinch = { tf: twoFinger(pts[0], pts[1]), k0: this.pl.k, yaw0: this.pl.yaw };
    else if (pts.length === 1) {
      const q = this.screenToTable(pts[0].x, pts[0].y, new THREE.Vector3());
      if (q) this.drag = { start: q, pos0: this.pl.pos.clone() };
    }
  }

  /** punctul de pe masă (m reali) de sub degetul de la (x, y) px CSS; stratul DOM acoperă tot ecranul, ca vederea XR */
  private screenToTable(x: number, y: number, out: THREE.Vector3): THREE.Vector3 | null {
    const r = this.overlay.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    const nx = ((x - r.left) / r.width) * 2 - 1, ny = -(((y - r.top) / r.height) * 2 - 1);
    const o = this.tmpA.setFromMatrixPosition(this.realView);
    const d = this.tmpB.set(nx, ny, 0.5).applyMatrix4(this.realProjInv).applyMatrix4(this.realView).sub(o).normalize();
    return rayToPlaneY(o, d, this.pl.pos.y, out);
  }
}
