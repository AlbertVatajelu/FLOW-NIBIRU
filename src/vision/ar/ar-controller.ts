/**
 * Modul AR (marker pe masă). Încărcat leneș, doar când utilizatorul alege „AR”; camera pornește doar la apăsarea
 * explicită a butonului. Reutilizează aceeași scenă, același pas, aceeași variantă și aceleași straturi.
 *
 * Lanț: cameră (sau simulare) → detecție ArUco în worker → poziția planșei → netezire 1€ → camera Three.js.
 * Stări: căutare → urmărire → instabil (< 0,7 s fără marker: modelul se estompează, nu sare) → pierdut (ascuns).
 * Nimic nu se înregistrează și nu se trimite: cadrele sunt analizate în memorie și aruncate.
 */
import * as THREE from 'three';
import { stepClock } from '../core/timeline';
import type { FlowVision } from '../integration/FlowVision';
import type { FrameInput } from '../rendering/scene';
import { h, Listeners } from '../ui/dom';
import { CameraError, CameraSource, CAMERA_MESSAGES, cameraSupport, type CameraInfo } from './camera-source';
import { MarkerTracker, type TrackResult } from './marker-tracker';
import { BOARD, BOARD_PHI0, boardAnchor, type BoardPlacement } from './marker-board';
import { applyARCamera } from './ar-camera';
import { PoseFilter, type Intrinsics, type Pose } from './pose';
import { SimSource } from './sim-source';

type ARState = 'intro' | 'starting' | 'searching' | 'tracking' | 'holding' | 'lost' | 'error';
const HOLD_MS = 700;
const ro = (n: number, d: number) => n.toFixed(d).replace('.', ',');
const QUALITY = { low: { label: 'Scăzută', w: 480 }, medium: { label: 'Medie', w: 640 }, high: { label: 'Înaltă', w: 800 } } as const;
type TrackQ = keyof typeof QUALITY;

export class ARController {
  /** adevărat cât timp camera (sau simularea) rulează și scena e randată peste imagine */
  active = false;
  private state: ARState = 'intro';
  private ls = new Listeners();
  private overlay: HTMLElement;
  private sheet: HTMLElement;
  private hud: HTMLElement;
  private statusEl: HTMLElement;
  private settingsEl: HTMLElement;
  private diagEl: HTMLElement;
  private video: HTMLVideoElement;
  private cam: CameraSource;
  private sim: SimSource | null = null;
  private tracker: MarkerTracker | null = null;
  private camInfo: CameraInfo | null = null;
  private filter = new PoseFilter();
  private pose: Pose | null = null;
  /** intrinsecii și mărimea imaginii analizate din cadrul care a dat poziția curentă */
  private poseFrame: { K: Intrinsics; w: number; h: number } | null = null;
  private lastPoseAt = 0;
  private lastResultAt = 0;
  private last: TrackResult | null = null;
  private reveal = 0;
  /** animația de apariție (macheta crește din foaie + un front de scanare); −1 = oprită */
  private growT = -1;
  private arCamera = new THREE.PerspectiveCamera(50, 1, 0.5, 30000);
  private placement = { scale: 1, thetaDeg: 0, liftMm: 0 };
  private anchor: { X: number; Z: number };
  private trackQ: TrackQ = 'medium';
  private fovDeg = 64;
  private w = 1; private h = 1;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { d0: number; s0: number; x0: number; th0: number } | null = null;

  constructor(private fv: FlowVision) {
    this.anchor = boardAnchor(fv.geo);
    this.video = h('video', { class: 'fv-ar-video', playsinline: '', muted: '', 'aria-hidden': 'true' }) as HTMLVideoElement;
    this.cam = new CameraSource(this.video);
    this.cam.onEnded = () => this.fail(new CameraError('ended', 'track ended'));
    this.statusEl = h('div', { class: 'fv-ar-status fv-glass', role: 'status', 'aria-live': 'polite' });
    this.settingsEl = h('div', { class: 'fv-ar-settings fv-glass', hidden: '' });
    this.diagEl = h('div', { class: 'fv-ar-diag fv-glass', hidden: '' });
    this.sheet = h('div', { class: 'fv-ar-sheet fv-glass', role: 'dialog', 'aria-label': 'Realitate augmentată', 'data-fv-occlude': '' });
    this.hud = h('div', { class: 'fv-ar-hud', hidden: '' },
      // cadrul de căutare: colțuri și o linie care mătură imaginea cât timp nu e găsită planșa (doar indicator)
      h('div', { class: 'fv-ar-scan', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('b')),
      this.statusEl,
      h('div', { class: 'fv-ar-actions' },
        h('button', { class: 'fv-btn', type: 'button', title: 'Recentrează modelul pe planșă', onClick: () => this.recenter() }, '↺ Recentrează'),
        h('button', { class: 'fv-btn', type: 'button', title: 'Setări AR', onClick: () => this.toggleSettings() }, '⚙ Setări'),
        h('button', { class: 'fv-btn fv-btn-primary', type: 'button', onClick: () => void this.fv.setMode('3d') }, '✕ Ieși din AR')),
      this.settingsEl, this.diagEl);
    this.overlay = h('div', { class: 'fv-ar' }, this.sheet, this.hud);
  }

  // ------------------------------------------------------------------ ciclu de viață
  /** deschide AR: ecranul de început (camera NU pornește încă) */
  async open(): Promise<void> {
    this.fv.root.insertBefore(this.video, this.fv.canvas);
    this.fv.ui.append(this.overlay);
    this.fv.root.classList.add('fv-ar-open');
    const r = this.fv.root.getBoundingClientRect(); this.resize(r.width, r.height);
    this.showIntro();
  }

  close() {
    this.stopSources();
    this.active = false;
    this.fv.scene.arCamera = null;
    this.growT = -1; this.fv.scene.setGrow(1);
    this.fv.scene.setAR(false);
    this.fv.scene.rig.controls.enabled = true;
    this.fv.canvas.style.opacity = '';
    this.fv.root.classList.remove('fv-ar-open', 'fv-ar-live');
    this.ls.clear();
    this.overlay.remove(); this.video.remove();
    this.state = 'intro';
  }

  dispose() { this.close(); }

  private stopSources() {
    this.cam.stop();
    this.tracker?.dispose(); this.tracker = null;
    this.sim?.dispose(); this.sim?.canvas.remove(); this.sim = null;
    this.pose = null; this.poseFrame = null; this.filter.reset(); this.last = null; this.reveal = 0;
  }

  // ------------------------------------------------------------------ ecrane
  private markersUrl(file: string) { return `${this.fv.baseUrl}markers/${file}`; }

  private showIntro() {
    this.state = 'intro';
    this.hud.hidden = true; this.sheet.hidden = false;
    const sup = cameraSupport();
    const wm = !sup.secure ? CAMERA_MESSAGES.insecure : !sup.getUserMedia ? CAMERA_MESSAGES.unsupported : null;
    const warn = wm ? h('p', { class: 'fv-ar-warn', role: 'alert' }, h('b', {}, `⚠ ${wm.title}. `), wm.help, ' Simularea și modul 3D funcționează și așa.') : '';
    const table = h('div', { class: 'fv-ar-nomarker', hidden: '' });
    this.sheet.replaceChildren(
      h('div', { class: 'fv-eyebrow' }, 'AR · festivalul pe masă'),
      h('h2', {}, 'Pune festivalul pe masă'),
      table,
      h('p', { class: 'fv-ar-or' }, 'Cu planșa-marker (orice telefon, simulare live):'),
      h('ol', { class: 'fv-ar-steps' },
        h('li', {}, 'Tipărește planșa-marker A4 la 100% sau deschide-o pe alt ecran.'),
        h('li', {}, 'Așaz-o pe masă, în lumină bună, fără reflexii.'),
        h('li', {}, 'Pornește camera și ține telefonul la 30–60 cm de foaie.')),
      h('div', { class: 'fv-ar-row' },
        h('a', { class: 'fv-btn', href: this.markersUrl('flow-marker-a4.pdf'), target: '_blank', rel: 'noopener' }, 'Planșa A4 (PDF)'),
        h('a', { class: 'fv-btn', href: this.markersUrl('ecran.html'), target: '_blank', rel: 'noopener' }, 'Planșa pe ecran'),
        h('a', { class: 'fv-btn', href: this.markersUrl('index.html'), target: '_blank', rel: 'noopener' }, 'Instrucțiuni')),
      warn,
      h('div', { class: 'fv-ar-row' },
        h('button', { class: 'fv-btn fv-btn-primary', type: 'button', disabled: !sup.secure || !sup.getUserMedia ? '' : undefined, onClick: () => void this.startCamera() }, '📷 Pornește camera'),
        h('button', { class: 'fv-btn', type: 'button', title: 'Testează AR fără cameră, cu o planșă simulată', onClick: () => void this.startSim() }, 'Simulare (fără cameră)'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => this.toggleDiag(true) }, 'Diagnostic'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => void this.fv.setMode('3d') }, 'Înapoi la 3D')),
      h('p', { class: 'fv-note' }, 'Camera e analizată doar pe acest dispozitiv: imaginile nu se înregistrează și nu se trimit nicăieri. Permisiunea se cere doar când apeși „Pornește camera”.'),
      this.diagEl,
    );
    void this.setupTable(table);
  }

  // ------------------------------------------------------------------ AR fără planșă
  /**
   * Varianta fără planșă, după dispozitiv:
   * - iPhone/iPad: AR Quick Look (aplicația AR a sistemului detectează masa); modelul e momentul curent al simulării,
   *   generat local ca USDZ (src/ar/quicklook.ts). Se pregătește imediat, ca butonul să deschidă direct, în același gest.
   * - Android (Chrome cu ARCore): WebXR „immersive-ar” (src/ar/xr-table.ts): telefonul detectează masa, atingi și
   *   festivalul apare acolo, cu simularea live. Sesiunea pornește direct din atingere (gestul trebuie păstrat).
   */
  private async setupTable(box: HTMLElement) {
    const alive = () => this.state === 'intro' && box.isConnected;
    let ql: typeof import('./quicklook') | null = null;
    try { ql = await import('./quicklook'); } catch { ql = null; }
    if (!alive()) return;
    if (ql?.quickLookSupported()) {
      const mod = ql;
      const fv = this.fv;
      const clock = stepClock(fv.store.state.step).label;
      type Kind = { build: (o: { onProgress: (k: number) => void }) => Promise<unknown>; cached: () => { blob: Blob; fileName: string } | null; ready: string };
      /** un buton: se pregătește modelul, apoi atingerea deschide Quick Look direct (în același gest, cum cere iOS) */
      const qlButton = (k: Kind, primary: boolean) => {
        const btn = h('button', { class: primary ? 'fv-btn fv-btn-primary' : 'fv-btn', type: 'button', disabled: '' }, 'În așteptare…') as HTMLButtonElement;
        const prepare = async () => {
          btn.disabled = true; btn.textContent = 'Pregătesc modelul…';
          try {
            await k.build({ onProgress: (p) => { if (alive()) btn.textContent = `Pregătesc modelul… ${Math.round(p * 100)}%`; } });
            if (!alive()) return;
            btn.disabled = false; btn.textContent = k.ready;
          } catch (e) {
            if (!alive()) return;
            btn.disabled = false; btn.textContent = 'Încearcă din nou';
            fv.toast((e as Error).message, 6000);
          }
        };
        this.ls.on(btn, 'click', () => {
          const r = k.cached();
          if (!r) { void prepare(); return; } // ora / varianta s-au schimbat: se regenerează, apoi încă o atingere
          try { mod.openQuickLookBlob(r.blob, r.fileName); } catch (e) { fv.toast((e as Error).message, 6000); }
        });
        return { btn, prepare };
      };
      // durata înregistrării: 1 pas = 1 / viteza redării (aceeași viteză ca pe ecran sau ca pe laptopul urmărit)
      const secs = h('span', {}, `~${Math.round(mod.animationSecondsFor(fv))} s`);
      const seara = qlButton({
        build: (o) => { secs.textContent = `~${Math.round(mod.animationSecondsFor(fv))} s`; return mod.buildFestivalAnimationUSDZ(fv, o); },
        cached: () => mod.getCachedFestivalAnimationUSDZ(fv), ready: '▶ Seara animată (înregistrare)',
      }, true);
      const moment = qlButton({ build: (o) => mod.buildFestivalUSDZ(fv, o), cached: () => mod.getCachedFestivalUSDZ(fv), ready: `📍 Doar ora ${clock}` }, false);
      const note = h('p', { class: 'fv-note' },
        'iPhone-ul scanează singur masa și așază macheta; o poți mări, roti și ocoli. Ambele machete sunt fișiere gata făcute: ',
        h('b', {}, 'nu urmăresc laptopul și nu se opresc la comandă'), '. ',
        h('b', {}, 'Seara animată:'), ' 16:00–03:00 în ', secs, ', în buclă: omuleții (unul ≈ 200 de persoane) merg între zone după fluxurile simulării, pereții cresc și se colorează după ocupare, bara din față arată ora. ',
        h('b', {}, `Ora ${clock}:`), ' macheta statică, exactă, a momentului ales.');
      box.replaceChildren(h('div', { class: 'fv-ar-nomarker-t' }, 'Fără planșă · iPhone'), h('div', { class: 'fv-ar-row' }, seara.btn, moment.btn), note, this.modesList(true));
      box.hidden = false;
      // întâi animația (cea cerută), apoi momentul: nu se construiesc două modele deodată pe telefon
      void seara.prepare().then(() => { if (alive()) void moment.prepare(); });
      return;
    }
    let xr: typeof import('./xr-table') | null = null;
    try { xr = await import('./xr-table'); if (!(await xr.xrTableSupported())) xr = null; } catch { xr = null; }
    if (!alive()) return;
    if (xr) {
      const mod = xr;
      const btn = h('button', { class: 'fv-btn fv-btn-primary', type: 'button' }, '📱 Scanează masa') as HTMLButtonElement;
      box.replaceChildren(
        h('div', { class: 'fv-ar-nomarker-t' }, 'Fără planșă · Android'),
        h('div', { class: 'fv-ar-row' }, btn),
        h('p', { class: 'fv-note' }, 'Mișcă încet telefonul deasupra mesei până apare cercul, apoi atinge ecranul: festivalul apare pe masă, cu simularea live. Două degete: mărești și rotești.'));
      box.hidden = false;
      this.ls.on(btn, 'click', () => {
        const fv = this.fv;
        const session = new mod.XRTableSession(fv);
        // pornește imediat, în același gest; la eșec aplicația e în 3D: redeschidem ecranul AR cu varianta cu planșă
        session.start().catch((e: unknown) => {
          fv.toast(`${(e as Error)?.message ?? String(e)} Folosește planșa-marker A4.`, 7000);
          void fv.setMode('ar');
        });
      });
      return;
    }
    // iPhone în browserul din altă aplicație (de ex. cititorul de QR): Quick Look nu se poate deschide de aici
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
    if (ios) {
      box.replaceChildren(h('p', { class: 'fv-note' }, 'Ești în browserul din altă aplicație (de ex. cititorul de QR), unde iPhone-ul nu poate deschide macheta pe masă. Deschide linkul în Safari (meniul ⋯ / „Deschide în Safari”) sau scanează codul cu aplicația Cameră. Planșa A4 de mai jos merge și de aici, cu simularea live.'), this.modesList(false));
      box.hidden = false;
      return;
    }
    // desktop / dispozitive fără variantă fără planșă: doar o notă
    box.replaceChildren(h('p', { class: 'fv-note' }, 'Fără planșă: pe iPhone (Safari) și pe Android (Chrome cu ARCore) festivalul se pune direct pe masă: deschide pagina de pe telefon.'));
    box.hidden = false;
  }

  /**
   * Pe scurt, ce e live și ce nu (iPhone). Machetele Quick Look sunt fișiere USDZ înregistrate: nu primesc comenzi.
   * Live = simularea rulează în pagină (planșa A4, WebXR pe Android, 3D); urmărirea laptopului vine din linkul QR local.
   */
  private modesList(withQuickLook: boolean): HTMLElement {
    const f = (this.fv as unknown as { liveSync?: { follower?: { status?: string } | null } }).liveSync?.follower ?? null;
    const board = !f ? 'live pe telefon; urmărește start / stop de pe laptop doar dacă pagina e deschisă din codul QR al laptopului (aceeași rețea Wi-Fi).'
      : f.status === 'live' ? 'live și urmărește acum laptopul: start, stop și ora vin de acolo.'
        : 'live; urmărește laptopul (start, stop, ora) cât timp legătura cu el e activă.';
    const li = (b: string, rest: string) => h('li', {}, h('b', {}, b), rest);
    return h('ul', { class: 'fv-ar-steps fv-note fv-ar-modes', 'aria-label': 'Ce e live și ce nu' },
      withQuickLook ? li('📍 Doar ora', ': macheta statică (Quick Look), un singur moment; nu se mișcă.') : '',
      withQuickLook ? li('▶ Seara animată', ': o înregistrare în buclă (Quick Look); n-o poți opri și nu urmărește laptopul.') : '',
      li('Planșa A4', `: ${board}`),
      li('Android (Chrome cu ARCore)', ': „Scanează masa”, fără planșă, live.'),
      li('3D pe telefon', ' („Înapoi la 3D”): live, cu zoom și rotire din degete.'));
  }

  private fail(e: unknown) {
    const err = e instanceof CameraError ? e : new CameraError('unknown', (e as Error)?.message ?? String(e));
    this.stopSources();
    this.active = false;
    this.fv.scene.arCamera = null; this.fv.scene.setAR(false); this.fv.scene.rig.controls.enabled = true;
    this.fv.canvas.style.opacity = '';
    this.fv.root.classList.remove('fv-ar-live');
    this.state = 'error';
    const m = CAMERA_MESSAGES[err.kind];
    this.hud.hidden = true; this.sheet.hidden = false;
    this.sheet.replaceChildren(
      h('div', { class: 'fv-eyebrow' }, 'AR · camera'),
      h('h2', {}, m.title),
      h('p', {}, m.help),
      h('p', { class: 'fv-note' }, `Detaliu tehnic: ${err.kind}${err.message ? ` · ${err.message}` : ''}`),
      h('div', { class: 'fv-ar-row' },
        h('button', { class: 'fv-btn fv-btn-primary', type: 'button', onClick: () => void this.startCamera() }, 'Reîncearcă'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => void this.startSim() }, 'Simulare (fără cameră)'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => this.toggleDiag(true) }, 'Diagnostic'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => void this.fv.setMode('3d') }, 'Înapoi la 3D')),
      this.diagEl,
    );
  }

  // ------------------------------------------------------------------ pornire
  private beginLive() {
    this.tracker = new MarkerTracker();
    this.tracker.processWidth = QUALITY[this.trackQ].w;
    this.tracker.fovDeg = this.fovDeg;
    this.tracker.onResult = (r) => this.onTrack(r);
    this.fv.scene.setAR(true, BOARD_PHI0);
    this.fv.scene.arCamera = this.arCamera;
    this.fv.scene.rig.controls.enabled = false;
    this.fv.root.classList.add('fv-ar-live');
    this.sheet.hidden = true; this.hud.hidden = false;
    this.state = 'searching';
    this.reveal = 0;
    this.active = true;
    this.bindGestures();
    this.resize(this.w, this.h);
  }

  private async startCamera(deviceId?: string) {
    this.state = 'starting';
    this.sheet.replaceChildren(h('div', { class: 'fv-eyebrow' }, 'AR'), h('h2', {}, 'Se pornește camera…'), h('p', { class: 'fv-note' }, 'Dacă browserul întreabă, permite accesul la cameră.'));
    this.stopSources();
    try {
      this.camInfo = await this.cam.start({ deviceId });
      this.video.hidden = false;
      this.beginLive();
    } catch (e) { this.fail(e); }
  }

  private async startSim() {
    this.stopSources();
    this.camInfo = null;
    this.sim = new SimSource(this.markersUrl('flow-marker-a4.svg'), 960, 540, this.fovDeg);
    try { await this.sim.ready; } catch (e) { this.fail(e); return; }
    this.sim.canvas.className = 'fv-ar-video fv-ar-sim';
    this.video.hidden = true;
    this.fv.root.insertBefore(this.sim.canvas, this.fv.canvas);
    this.beginLive();
    this.toastSim();
  }

  private toastSim() { this.fv.toast('SIMULARE: planșă randată, nu imaginea camerei. Verifică detecția și randarea, nu camera telefonului.', 5000); }

  // ------------------------------------------------------------------ urmărire
  private onTrack(r: TrackResult) {
    const now = performance.now();
    const dt = this.lastResultAt ? Math.min(0.25, (now - this.lastResultAt) / 1000) : 0;
    this.lastResultAt = now;
    this.last = r;
    if (r.pose) {
      // după o pierdere, poziția nouă se aplică direct (fără „zbor” prin cameră); la fel când imaginea analizată își
      // schimbă mărimea (rotirea ecranului, altă cameră): poziția veche e în alt cadru de imagine, nu se netezește spre ea
      const pf = this.poseFrame;
      if (now - this.lastPoseAt > HOLD_MS || !pf || pf.w !== r.w || pf.h !== r.h) this.filter.reset();
      this.pose = this.filter.filter(r.pose, dt);
      // intrinsecii și mărimea imaginii din ACELAȘI cadru ca poziția (rezultatele fără poziție nu le mai schimbă)
      this.poseFrame = { K: r.K, w: r.w, h: r.h };
      this.lastPoseAt = now;
    }
  }

  get tracking() { return this.active && (this.state === 'tracking' || this.state === 'holding'); }

  /** un cadru AR: trimite imaginea la detecție, actualizează starea, poziționează camera și randează */
  frame(dt: number, t: number, f: FrameInput) {
    if (!this.active || !this.tracker) return;
    const src: { el: CanvasImageSource; w: number; h: number } | null = this.sim
      ? (this.sim.step(dt), { el: this.sim.canvas, w: this.sim.width, h: this.sim.height })
      : this.video.videoWidth ? { el: this.video, w: this.video.videoWidth, h: this.video.videoHeight } : null;
    if (src) this.tracker.submit(src.el, src.w, src.h);

    const now = performance.now();
    const since = now - this.lastPoseAt;
    const prev = this.state;
    this.state = !this.pose ? 'searching' : since < 250 ? 'tracking' : since < HOLD_MS ? 'holding' : 'lost';
    if (prev !== this.state) this.renderStatus();
    // planșa (re)găsită după ce macheta era ascunsă: macheta crește din foaie
    if (this.state === 'tracking' && (prev === 'searching' || prev === 'lost') && !f.reducedMotion) { this.growT = 0; this.fv.scene.setGrow(0); }
    if (this.growT >= 0) {
      this.growT = Math.min(1, this.growT + dt / 1.25);
      const k = this.growT, c1 = 1.70158, c3 = c1 + 1;
      const back = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); // ușoară depășire la final
      this.fv.scene.setGrow(Math.min(1.06, back));
      this.fv.scene.atmosphere.setReveal(k < 1 ? k : -1);
      if (k >= 1) { this.growT = -1; this.fv.scene.setGrow(1); }
    }
    const target = this.state === 'tracking' ? 1 : this.state === 'holding' ? 0.45 : 0;
    const k = f.reducedMotion ? 1 : Math.min(1, dt * (target > this.reveal ? 3 : 6));
    this.reveal += (target - this.reveal) * k;
    this.fv.canvas.style.opacity = this.reveal.toFixed(3);
    this.fv.root.style.setProperty('--fv-ar-reveal', this.reveal.toFixed(3));

    if (this.pose && src && this.poseFrame) this.placeCamera(this.pose, this.poseFrame);
    this.fv.scene.frame(dt, t, f);
    if (!this.diagEl.hidden && now - this.diagAt > 500) { this.diagAt = now; void this.renderDiag(); }
  }

  /**
   * Camera Three.js din poziția planșei (vezi ar-camera.ts).
   */
  private placeCamera(pose: Pose, pf: { K: Intrinsics; w: number; h: number }) {
    const pl: BoardPlacement = { mmPerM: BOARD.modelMmPerM * this.placement.scale, theta: (this.placement.thetaDeg * Math.PI) / 180, liftMm: this.placement.liftMm, anchor: this.anchor };
    applyARCamera(this.arCamera, pose, pl, pf.K, pf.w, pf.h, this.w, this.h);
  }

  resize(w: number, h: number) { this.w = Math.max(1, w); this.h = Math.max(1, h); }

  // ------------------------------------------------------------------ interfață în timpul AR
  private renderStatus() {
    const sim = this.sim ? 'SIMULARE · ' : '';
    const map: Record<ARState, [string, string]> = {
      intro: ['', ''], starting: ['…', 'Se pornește camera'], error: ['!', 'Eroare cameră'],
      searching: ['◌', `${sim}Caut planșa-marker. Ține foaia întreagă în cadru, la 30–60 cm.`],
      tracking: ['●', `${sim}Planșă găsită`],
      holding: ['◐', `${sim}Urmărire instabilă: ține camera spre planșă`],
      lost: ['○', `${sim}Marker pierdut: modelul e ascuns până revii cu camera spre foaie`],
    };
    const [icon, text] = map[this.state];
    this.statusEl.dataset.s = this.state;
    this.hud.dataset.s = this.state;
    this.statusEl.replaceChildren(h('span', { class: 'fv-ar-dot', 'aria-hidden': 'true' }, icon), text);
  }

  private recenter() {
    this.placement = { scale: 1, thetaDeg: 0, liftMm: 0 };
    this.filter.reset(); this.tracker?.resetContinuity();
    if (!this.settingsEl.hidden) this.renderSettings();
  }

  private toggleSettings(force?: boolean) {
    const open = force ?? this.settingsEl.hidden;
    this.settingsEl.hidden = !open;
    if (open) { this.diagEl.hidden = true; this.renderSettings(); }
  }

  private renderSettings() {
    const slider = (label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, set: (v: number) => void) => {
      const out = h('output', {}, fmt(value));
      const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label }) as HTMLInputElement;
      input.addEventListener('input', () => { const v = Number(input.value); set(v); out.textContent = fmt(v); });
      return h('label', { class: 'fv-ar-slider' }, h('span', {}, label), input, out);
    };
    const qSel = h('select', { class: 'fv-select', 'aria-label': 'Calitatea urmăririi' }, ...Object.entries(QUALITY).map(([k, v]) => h('option', { value: k, selected: k === this.trackQ ? '' : undefined }, `${v.label} (${v.w} px)`))) as HTMLSelectElement;
    qSel.addEventListener('change', () => { this.trackQ = qSel.value as TrackQ; if (this.tracker) this.tracker.processWidth = QUALITY[this.trackQ].w; });
    this.settingsEl.replaceChildren(
      h('div', { class: 'fv-eyebrow' }, 'Setări AR'),
      slider('Scară', 50, 250, 5, Math.round(this.placement.scale * 100), (v) => `${v}%`, (v) => { this.placement.scale = v / 100; }),
      slider('Rotație', -180, 180, 5, this.placement.thetaDeg, (v) => `${v}°`, (v) => { this.placement.thetaDeg = v; }),
      slider('Înălțime peste foaie', 0, 40, 1, this.placement.liftMm, (v) => `${v} mm`, (v) => { this.placement.liftMm = v; }),
      slider('Câmp vizual cameră', 45, 85, 1, this.fovDeg, (v) => `${v}°`, (v) => { this.fovDeg = v; if (this.tracker) { this.tracker.fovDeg = v; this.tracker.resetContinuity(); } this.filter.reset(); }),
      h('label', { class: 'fv-ar-slider' }, h('span', {}, 'Calitatea urmăririi'), qSel),
      h('div', { class: 'fv-ar-row' },
        h('button', { class: 'fv-btn', type: 'button', disabled: this.sim ? '' : undefined, onClick: () => void this.switchCamera() }, 'Schimbă camera'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => this.toggleDiag(true) }, 'Diagnostic'),
        h('button', { class: 'fv-btn', type: 'button', onClick: () => this.toggleSettings(false) }, 'Închide')),
      h('p', { class: 'fv-note' }, 'Gesturi: trage cu un deget pentru rotație, ciupește cu două degete pentru scară. „Câmp vizual” corectează înclinarea dacă modelul pare să alunece la margini.'),
    );
  }

  private async switchCamera() {
    try {
      const info = await this.cam.next();
      if (!info) { this.fv.toast('Există o singură cameră disponibilă.'); return; }
      this.camInfo = info; this.filter.reset(); this.tracker?.resetContinuity();
    } catch (e) { this.fail(e); }
  }

  // ------------------------------------------------------------------ diagnostic
  private toggleDiag(force?: boolean) {
    const open = force ?? this.diagEl.hidden;
    this.diagEl.hidden = !open;
    if (open) { this.settingsEl.hidden = true; void this.renderDiag(true); }
  }

  private diagCams: MediaDeviceInfo[] | null = null;
  private diagAt = 0;
  private async renderDiag(refreshDevices = false) {
    if (refreshDevices) { this.diagCams = await this.cam.list(); }
    const sup = cameraSupport();
    // contextul existent al scenei (nu se creează contexte noi: browserul limitează numărul lor)
    const ctx = this.fv.scene.renderer.getContext();
    const gl = !!ctx && !ctx.isContextLost();
    const glLabel = !ctx ? 'indisponibil' : ctx.isContextLost() ? 'context pierdut' : typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext ? 'WebGL 2' : 'WebGL 1';
    const row = (ok: boolean | null, label: string, value: string) => h('tr', {}, h('td', {}, ok === null ? '·' : ok ? '✓' : '✗'), h('th', {}, label), h('td', {}, value));
    const r = this.last;
    const tr = this.tracker;
    this.diagEl.replaceChildren(
      h('div', { class: 'fv-eyebrow' }, 'Diagnostic cameră și urmărire'),
      h('table', { class: 'fv-ar-table' },
        row(sup.secure, 'Context securizat', sup.secure ? `da (${location.protocol}//${location.host})` : 'nu: camera cere HTTPS sau localhost'),
        row(sup.getUserMedia, 'API cameră', sup.getUserMedia ? 'disponibil' : 'lipsă în acest browser'),
        row(gl, 'WebGL', glLabel),
        row(typeof Worker !== 'undefined', 'Web Worker', typeof Worker !== 'undefined' ? (tr ? (tr.usingWorker ? 'detecția rulează în worker' : 'detecția rulează pe firul principal') : 'disponibil') : 'lipsă'),
        row(this.diagCams ? this.diagCams.length > 0 : null, 'Camere găsite', this.diagCams ? `${this.diagCams.length}${this.diagCams.some((c) => c.label) ? ` (${this.diagCams.map((c) => c.label || '?').join('; ')})` : ' (etichetele apar după permisiune)'}` : '—'),
        row(this.sim ? null : this.camInfo ? true : null, 'Sursa activă', this.sim ? 'SIMULARE (planșă randată)' : this.camInfo ? `${this.camInfo.label} · ${this.camInfo.width}×${this.camInfo.height} · ${this.camInfo.facing}` : 'oprită'),
        row(null, 'Analiză', tr ? `${ro(tr.detectFps, 1)} cadre/s · ${r ? ro(r.ms, 0) : '—'} ms/cadru · ${r ? `${r.w}×${r.h}` : '—'}` : '—'),
        row(r ? r.seen.length > 0 : null, 'Markere văzute', r ? (r.seen.length ? r.seen.join(', ') : 'niciunul') : '—'),
        row(r?.pose ? r.rms <= 1.5 : null, 'Eroare reproiecție', r?.pose ? `${ro(r.rms, 2)} px` : r?.reason ?? '—'),
        row(null, 'Distanța până la foaie', this.pose ? `${Math.round(Math.hypot(...this.pose.t) / 10)} cm` : '—'),
        row(tr?.lastError ? false : null, 'Ultima eroare', tr?.lastError ?? '—'),
      ),
      h('div', { class: 'fv-ar-row' },
        this.sim ? h('button', { class: 'fv-btn', type: 'button', title: 'Ascunde planșa 2 s: testează „marker pierdut” și revenirea', onClick: () => { this.sim!.hideUntil = performance.now() + 2000; } }, 'Test: ascunde planșa 2 s') : '',
        h('button', { class: 'fv-btn', type: 'button', onClick: () => this.toggleDiag(false) }, 'Închide')),
      h('p', { class: 'fv-note' }, 'Valori măsurate pe acest dispozitiv, în timp real. Nimic nu e trimis în afara browserului.'),
    );
  }

  // ------------------------------------------------------------------ gesturi
  private bindGestures() {
    this.ls.clear();
    const el = this.fv.canvas;
    const dist = () => { const p = [...this.pointers.values()]; return p.length < 2 ? 0 : Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
    this.ls.on(el, 'pointerdown', ((e: PointerEvent) => {
      if (!this.active) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.gesture = { d0: dist(), s0: this.placement.scale, x0: e.clientX, th0: this.placement.thetaDeg };
    }) as EventListener);
    this.ls.on(el, 'pointermove', ((e: PointerEvent) => {
      if (!this.active || !this.pointers.has(e.pointerId) || !this.gesture) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size >= 2) {
        const d = dist(); if (this.gesture.d0 > 10 && d > 0) this.placement.scale = Math.min(2.5, Math.max(0.5, this.gesture.s0 * (d / this.gesture.d0)));
      } else {
        this.placement.thetaDeg = ((this.gesture.th0 + (e.clientX - this.gesture.x0) * 0.4 + 540) % 360) - 180;
      }
    }) as EventListener);
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); this.gesture = this.pointers.size ? { d0: dist(), s0: this.placement.scale, x0: [...this.pointers.values()][0].x, th0: this.placement.thetaDeg } : null; };
    this.ls.on(el, 'pointerup', up as EventListener); this.ls.on(el, 'pointercancel', up as EventListener);
    this.renderStatus();
  }
}
