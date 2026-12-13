/**
 * FlowVision: modulul complet (date → stare → scenă → interfață), fără framework.
 * O singură stare canonică (Store), un singur timeline autoritar, o singură buclă de randare.
 */
import '@fontsource-variable/geist';
import '@fontsource/barlow-condensed/700.css';
import '../ui/styles.css';
// Obsidian: ordinea contează (jetoanele în styles.css, apoi componentele, la urmă adaptarea pe ecrane mici)
import '../ui/inspector.css';
import '../ui/playback.css';
import '../ui/map-labels.css';
import '../ui/responsive-obsidian.css';
import * as THREE from 'three';
import { ReplayDataProvider, webSha256 } from '../adapters/replay-adapter';
import { MobilityAdapter } from '../adapters/mobility-adapter';
import { UnavailableForecastProvider, type ForecastDataProvider } from '../adapters/forecast-adapter';
import { Store, initialState, type StateChange } from '../core/state';
import { Timeline, stepClock } from '../core/timeline';
import { RenderLoop } from '../core/loop';
import { busiestMoment, snapshot, visualOccupancy, zoneOrder, type ZoneSnap } from '../core/snapshot';
import { occupancyPct, formatInt, formatPct, formatSigned, STATUS_ICON, STATUS_LABEL } from '../core/status';
import type { GeoData, LayerToggles, Mode, MobilityRun, Quality, SceneState, StatusLevel, Variant } from '../core/types';
import { FestivalScene } from '../rendering/scene';
import type { Insets } from '../rendering/camera';
import { resolveQuality, PRESETS, type QualityPreset } from '../rendering/quality';
import { gpuName, isSoftwareGpu } from '../rendering/renderer';
import { FlowLayer } from '../flows/flow-renderer';
import { SpatialHeatmap } from '../crowds/density';
import { LabelLayer } from '../ui/labels';
import { TimelineControls, type Bookmark } from '../ui/timeline-controls';
import { TopControls } from '../ui/controls';
import { SelectionPanel } from '../ui/selection-panel';
import { Legend } from '../ui/legend';
import { ShopPins, ShopNames, NAMES_DISTANCE } from '../ui/shop-pins';
import { ShopsPanel, ShopCard, type CardBounds } from '../ui/shops-panel';
import * as shopBuildings from '../buildings/shops';
import { h, Listeners } from '../ui/dom';
import { Presentation } from '../ui/presentation';
import { ShareQR } from '../ui/share-qr';
import { SyncFollower, SyncLeader, type FollowerStatus } from './live-sync';
import { LeftToolbar } from '../ui/toolbar';
import { attachSheetDrag } from '../ui/sheet-drag';
import { isLocalHost } from '../core/share-link';
import type { ARController } from '../ar/ar-controller';

/**
 * Legătura opțională cu standurile 3D (src/buildings/shops.ts): evidențierea standului selectat și poziția lui reală.
 * Accesată defensiv (fără dependență de forma exactă a API-ului): dacă lipsește, pinii și selecția merg la fel.
 */
type ShopStandInfo = { mode?: string; ground?: THREE.Vector3; position?: THREE.Vector3 };
const standHooks = shopBuildings as unknown as {
  highlightShop?: (id: number | null) => unknown;
  getShopIndex?: () => ReadonlyMap<number, ShopStandInfo>;
};
function highlightStand(id: number | null) {
  try { standHooks.highlightShop?.(id); } catch { /* evidențierea standului e doar decor */ }
}
/** standurile libere pot fi împinse în afara clădirilor: pinul urmează standul desenat (fațadele rămân pe locul oficial) */
function standPlace(id: number): { x: number; z: number; top?: number } | null {
  const s = standHooks.getShopIndex?.().get(id);
  if (!s?.position) return null;
  if (s.mode === 'stand' && s.ground) return { x: s.ground.x, z: s.ground.z, top: 2 * s.position.y - s.ground.y };
  // fațadă cu țiglă pe acoperiș: pinul stă deasupra țiglei (punctul de privit e chiar pe acoperiș)
  if (s.mode === 'fatada' && s.ground && s.position.y - s.ground.y > 2.4) return { x: s.position.x, z: s.position.z, top: s.position.y };
  return null;
}

export interface FlowVisionOptions {
  /** furnizorul de replay; implicit se încarcă `${assetBaseUrl}data/replay-bundle.json` */
  dataProvider?: ReplayDataProvider;
  forecastProvider?: ForecastDataProvider;
  /** baza URL a resurselor (cu „/” la final); implicit relativă la pagină */
  assetBaseUrl?: string;
  initialVariant?: Variant;
  initialSeed?: number;
  initialStep?: number;
  initialMode?: Mode;
  initialZone?: string | null;
  /** straturile de pornire (peste cele implicite), de ex. din linkul QR */
  initialLayers?: Partial<LayerToggles>;
  /** telefonul urmărește live laptopul (`?follow=1` din codul QR local; src/integration/live-sync.ts) */
  follow?: boolean;
  quality?: Quality;
  theme?: 'night';
  /** intrarea cinematică a camerei la pornire (decor; implicit da, oprită la „mișcare redusă”) */
  intro?: boolean;
  onZoneSelected?: (zoneId: string | null) => void;
  onStepChanged?: (step: number, clock: string) => void;
  onModeChanged?: (mode: Mode) => void;
  onError?: (error: Error) => void;
  // FLOW: opțiunile de mai jos leagă modulul de aplicația FLOW (src/components/MapSwitch.tsx, shared/vision.ts)
  /** FLOW: fluxurile vin de la gazdă, nu din fișierele data/mobility; `get` dă null când lipsesc, cu motivul în lastError */
  mobility?: { get(variant: Variant, seed: number): Promise<MobilityRun | null>; lastError: string | null };
  /** FLOW: pasul îl dă gazda (ceasul HUD-ului sau pasul live): bara de redare și semnele de carte se ascund */
  controlled?: boolean;
  /** FLOW: estimarea FLOW, ca la Operator: fără comparația A/B, fără prezentare și fără fila „Impact FLOW” */
  estimate?: boolean;
  /** FLOW: alertele nu ajung aici (telefonul, R7): rândul „Alertă publică FLOW” se ascunde, nu spune „niciuna” */
  noAlerts?: boolean;
  /** FLOW: ziua live: pașii de după `knownSteps` nu se cunosc încă (vezi updateData) */
  live?: boolean;
  /** FLOW: textul insignei (implicit „SIMULAT”, regula R3 din kit) */
  badge?: string;
  /** FLOW: fără butonul QR (pagina e deja pe telefon) */
  noQR?: boolean;
  /** FLOW: calea și parametrii în plus ai linkului din QR (ex. '/vision', { day: '2' }) */
  share?: { path: string; extra: Record<string, string> };
}

export class FlowVision {
  readonly root: HTMLElement;
  readonly store: Store;
  timeline!: Timeline;
  scene!: FestivalScene;
  replay!: ReplayDataProvider;
  geo!: GeoData;
  readonly ready: Promise<void>;
  readonly metrics = { startedAt: performance.now(), dataLoadedMs: 0, interactiveMs: 0, fps: 0, frameMs: 0, device: '', gpu: '' };
  readonly canvas: HTMLCanvasElement;
  readonly ui: HTMLElement;
  private loop: RenderLoop;
  private ls = new Listeners();
  private unsub: (() => void)[] = [];
  private labels?: LabelLayer; private tlc?: TimelineControls; private top?: TopControls; private panel?: SelectionPanel; private legend?: Legend;
  private flows?: FlowLayer; private spatial?: SpatialHeatmap; private presentation?: Presentation;
  /** ecranul împărțit: fluxurile variantei B (dreapta); `flows` desenează A (stânga). Creat la prima comparație */
  private flowsB?: FlowLayer;
  /** magazinele: pinii (WebGL), numele la apropiere, directorul „Magazine”, fișa magazinului selectat */
  private shopPins?: ShopPins; private shopNames?: ShopNames; private shopsPanel?: ShopsPanel; private shopCard?: ShopCard;
  /** butonul QR: același moment pe telefon (src/ui/share-qr.ts) */
  private shareQR?: ShareQR;
  private toolbar?: LeftToolbar;
  private wasPanelOpen = false;
  private panelOpenedOnce = false;
  private syncLeader?: SyncLeader;
  private syncFollower?: SyncFollower;
  private followBadge?: HTMLElement;
  private selectedShop: number | null = null;
  private shopBounds: CardBounds = { w: 1, h: 1, top: 70, bottom: 1 };
  private shopFocus = new THREE.Vector3();
  private ar: ARController | null = null;
  private order: number[] = [];
  private forecast: ForecastDataProvider;
  private mobilityAdapter!: Pick<MobilityAdapter, 'get' | 'lastError'>; // FLOW: sau options.mobility
  /** FLOW: în live, câți pași sunt cunoscuți (AR-ul animat nu trece de ei) */
  knownSteps = Infinity;
  private mobility: MobilityRun | null = null;
  /** fluxurile modelului pentru varianta și sămânța curente (null până se încarcă sau dacă lipsesc); doar citire */
  get mobilityRun(): MobilityRun | null { return this.mobility; }
  private mobilityFor = '';
  /** încărcarea fluxurilor pentru `mobilityFor` s-a terminat (cu date sau fără) */
  private mobilitySettled = false;
  /** comparația (Compară: împărțit / diferență): mobilitatea ambelor variante, pentru aceeași sămânță (MobilityAdapter, cu cache) */
  private mobilityAB: { A: MobilityRun | null; B: MobilityRun | null } = { A: null, B: null };
  private mobilityABFor = '';
  private snaps: ZoneSnap[] = [];
  private occA: number[] = []; private occB: number[] = [];
  private abBlend = 1; // 0 = A, 1 = B (tranziție animată la schimbarea variantei)
  private toastEl: HTMLElement; private toastTimer = 0;
  private statsEl: HTMLElement; private compassArrow: HTMLElement;
  private splitTags: HTMLElement[] = [];
  /** ultima stare văzută a inspectorului în ecranul împărțit (deschis / închis): la schimbare se reface împărțirea */
  private splitPanelSeen = false;
  private fpsAcc = { n: 0, t: 0, low: 0 };
  private destroyed = false;
  readonly baseUrl: string;
  private resizeObs: ResizeObserver | null = null;
  private zoneNames: Record<string, string> = {};
  /** timpul animațiilor (s): suma pașilor dt, continuă și când cadrele vin din bucla WebXR */
  private clock = 0;
  /**
   * timpul mișcării conduse de simulare (s): Timeline.motionTime = (pas + fază) × MOTION_SECONDS_PER_STEP. Același pentru
   * mulțime și fluxuri, 3D / Hartă / AR / WebXR și ambele jumătăți ale ecranului împărțit; pe pauză stă pe loc
   */
  private get crowdClock() { return this.timeline ? this.timeline.motionTime : 0; }
  /** WebXR „AR pe masă” (src/ar/xr-table.ts): cadrele vin din bucla sesiunii XR, bucla proprie e oprită */
  private xr = false;

  constructor(readonly container: HTMLElement, readonly options: FlowVisionOptions = {}) {
    this.baseUrl = options.assetBaseUrl ?? new URL('./', document.baseURI).href;
    this.forecast = options.forecastProvider ?? new UnavailableForecastProvider();
    this.store = new Store(initialState({
      // FLOW: fără seed-ul și pasul aleși pe replay-ul vechi (2030, 67); seed-ul se ia din date în init()
      variant: options.initialVariant ?? 'B', seed: options.initialSeed ?? 0, step: options.initialStep ?? 0,
      mode: options.initialMode === 'ar' ? '3d' : options.initialMode ?? '3d', quality: options.quality ?? 'auto',
      selectedZone: options.initialZone === undefined ? 'center' : options.initialZone,
      ...(options.initialLayers ? { layers: options.initialLayers as LayerToggles } : {}),
      reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    }));
    this.canvas = h('canvas', { class: 'fv-canvas', tabindex: 0, 'aria-label': 'Modelul 3D al festivalului' });
    this.ui = h('div', { class: 'fv-ui' });
    this.toastEl = h('div', { class: 'fv-toast fv-glass', role: 'status', style: 'display:none' });
    this.statsEl = h('div', { class: 'fv-stats fv-glass' });
    this.compassArrow = h('span', {}, 'N↑');
    this.root = h('div', { class: 'fv-root' }, this.canvas, this.ui);
    this.root.append(h('div', { class: 'fv-loading' }, h('div', {}, h('div', { class: 'fv-logo' }, h('b', {}, 'FLOW'), h('span', {}, 'Vision')), h('p', {}, 'Se încarcă replay-ul și harta…'))));
    container.append(this.root);
    // același timp ca înainte (suma pașilor), dar ținut aici: continuă și peste cadrele conduse de WebXR
    this.loop = new RenderLoop((dt) => this.frame(dt, (this.clock += dt)));
    this.ready = this.init().catch((e: Error) => { this.showError(e); this.options.onError?.(e); throw e; });
    this.ready.catch(() => undefined);
  }

  // ------------------------------------------------------------------ inițializare
  private async init() {
    const [geo, replay] = await Promise.all([
      fetch(`${this.baseUrl}data/geo.json`).then((r) => { if (!r.ok) throw new Error(`geometria nu a putut fi citită (HTTP ${r.status})`); return r.json() as Promise<GeoData>; }),
      this.options.dataProvider ? Promise.resolve(this.options.dataProvider) : ReplayDataProvider.load(`${this.baseUrl}data/replay-bundle.json`),
    ]);
    if (this.destroyed) return;
    this.geo = geo; this.replay = replay;
    this.order = zoneOrder(replay, geo.zones.map((z) => z.id));
    for (const z of replay.zones) this.zoneNames[z.id] = z.short;
    this.timeline = new Timeline(this.store, replay.steps);
    // valori venite din link (QR): pasul în interval, zona doar dacă există
    this.timeline.setStep(this.store.state.step);
    const z0 = this.store.state.selectedZone;
    if (z0 && !geo.zones.some((z) => z.id === z0)) this.store.set({ selectedZone: 'center' });
    if (!replay.seeds.includes(this.store.state.seed)) this.store.set({ seed: replay.seeds[0] });
    this.metrics.dataLoadedMs = performance.now() - this.metrics.startedAt;
    this.mobilityAdapter = this.options.mobility ?? new MobilityAdapter(this.baseUrl + 'data/', (u) => fetch(u), globalThis.crypto?.subtle ? webSha256 : undefined);

    const q = this.qualityPreset(this.store.state.quality);
    // FLOW: în live viitorul nu se cunoaște: bugetul de particule merge până la zona „plină” (110% din capacitate)
    const maxOcc = this.options.live ? replay.zones.map((z) => z.capacityPersons * 1.1) : replay.maxOccupancyByZone();
    this.scene = new FestivalScene(this.canvas, geo, maxOcc, q);
    this.metrics.gpu = gpuName(this.scene.renderer);
    // AUTO pe randare software (fără placă video): direct LOW, altfel primele secunde ar rula la 2–3 cadre/s
    if (this.store.state.quality === 'auto' && isSoftwareGpu(this.metrics.gpu) && q.name !== 'low') {
      this.scene.applyQuality(PRESETS.low);
      this.toast('Calitate automată: scăzută. Browserul randează fără placă video (randare software).', 6000);
    }
    this.flows = new FlowLayer(geo, this.scene.overlay);
    this.spatial = new SpatialHeatmap(geo, this.scene.overlay);
    this.shopPins = new ShopPins(geo, this.scene, standPlace);
    this.buildUI();
    this.bindInput();
    this.unsub.push(this.store.subscribe((c) => this.onChange(c)));
    this.resize();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.root);
    // panoul și timeline-ul își schimbă înălțimea (conținut, „Detalii”): reîncadrăm fără a redimensiona randarea
    const layoutObs = new ResizeObserver(() => this.layoutCamera());
    if (this.tlc) layoutObs.observe(this.tlc.root);
    if (this.panel) layoutObs.observe(this.panel.root);
    this.unsub.push(() => layoutObs.disconnect());
    this.ls.on(document, 'visibilitychange', () => { if (document.hidden) this.loop.stop(); else if (!this.destroyed && !this.xr) this.loop.start(); });
    this.scene.rig.setMode(this.store.state.mode, true);
    if (this.options.intro !== false && !this.store.state.reducedMotion) this.scene.rig.intro();
    this.refreshNumeric();
    this.loadMobility();
    this.loadMobilityAB();
    this.root.querySelector('.fv-loading')?.remove();
    this.loop.start();
    this.metrics.device = `${navigator.userAgent}`;
    if (this.options.initialMode === 'ar') void this.enterAR();
  }

  private qualityPreset(q: Quality): QualityPreset { return resolveQuality(q); }

  private buildUI() {
    const st = this.store.state;
    this.labels = new LabelLayer(this.geo, (id) => this.selectZone(id, true));
    this.root.insertBefore(this.labels.root, this.ui);
    // laptopul (pagina de pe localhost) trimite starea la telefoane din momentul în care deschizi codul QR
    // FLOW: releul local (/__fv/sync) nu există în aplicația FLOW, deci fără SyncLeader când pasul îl dă gazda
    if (isLocalHost(location.hostname) && !this.options.controlled) this.syncLeader = new SyncLeader(this.store, () => this.timeline);
    this.shareQR = this.options.noQR ? undefined : new ShareQR(this.store, {
      zoneName: (id) => this.geo.zones.find((z) => z.id === id)?.name ?? id,
      onOpenChange: (open) => { if (open) { this.top?.toggleSettings(false); this.syncLeader?.start(); } },
      leader: this.syncLeader,
      share: this.options.share,
    });
    if (this.options.follow && !isLocalHost(location.hostname)) this.startFollowing();
    this.top = new TopControls(this.store, {
      qrButton: this.shareQR?.button,
      badge: this.options.badge ?? 'SIMULAT',
      estimate: this.options.estimate,
      seeds: this.replay.seeds,
      onSettingsChange: (open) => { if (open) this.shareQR?.close(); this.toolbar?.setActive('layers', open); },
      notice: this.replay.notice, people: this.replay.manifest.people, forecastAvailable: this.forecast.available, forecastReason: this.forecast.reason,
      onResetView: () => this.scene.rig.reset(this.store.state.mode === 'map' ? 'map' : '3d', this.store.state.reducedMotion),
      onResetApp: () => this.resetApp(),
      onPresent: () => this.togglePresentation(),
      onMode: (m) => void this.setMode(m),
      onShops: () => this.toggleShops(),
    });
    // bara de unelte din stânga (Obsidian): Căutare / Locuri deschid directorul de locuri, Straturi = setările, Revino = vederea inițială
    this.toolbar = new LeftToolbar({
      onSearch: () => this.toggleShops(true),
      onLocations: () => this.toggleShops(),
      onLayers: () => this.top?.toggleSettings(),
      onResetView: () => this.scene.rig.reset(this.store.state.mode === 'map' ? 'map' : '3d', this.store.state.reducedMotion),
    });
    this.tlc = new TimelineControls(this.store, this.timeline, this.replay.seeds, this.bookmarks(st.seed), (b) => this.goBookmark(b));
    // FLOW: pasul îl dă gazda: bara de redare nu se arată (layoutCamera o socotește 0)
    this.tlc.root.hidden = !!this.options.controlled;
    // FLOW: în estimare varianta e a gazdei (A = B = ce vede FLOW): fără comutatorul A/B din bara de redare
    if (this.options.estimate) this.tlc.root.querySelector('.fv-pb-ab')?.remove();
    this.panel = new SelectionPanel(() => this.selectZone(null));
    // pe telefon: foaia de jos se trage în sus / jos (src/ui/sheet-drag.ts)
    this.unsub.push(attachSheetDrag(this.panel.root, { onDismiss: () => this.selectZone(null) }));
    this.legend = new Legend();
    this.presentation = new Presentation(this);
    const compass = h('div', { class: 'fv-compass fv-glass', title: 'Nordul geografic', 'aria-hidden': 'true' }, this.compassArrow);
    this.ui.append(this.top.brand, this.top.modes, this.top.right, this.top.settings, this.toolbar.root, ...(this.shareQR ? [this.shareQR.root] : []), this.legend.root, compass, this.panel.root, this.tlc.root, this.toastEl, this.statsEl, this.presentation.root,
      ...(this.splitTags = [h('div', { class: 'fv-split-tag fv-glass', style: 'left:14px', 'data-fv-occlude': '' }), h('div', { class: 'fv-split-tag fv-glass', style: 'left:calc(50% + 14px)', 'data-fv-occlude': '' })]), h('div', { class: 'fv-split-divider' }));
    this.buildShopsUI();
    this.updateSpark();
  }

  /** magazinele: numele (sub etichetele zonelor), fișa, directorul „Magazine” */
  private buildShopsUI() {
    const pins = this.shopPins; if (!pins || !this.labels) return;
    const zone = (id: string) => this.geo.zones.find((z) => z.id === id);
    this.shopNames = new ShopNames(this.geo);
    this.root.insertBefore(this.shopNames.root, this.labels.root);
    this.shopCard = new ShopCard((id) => zone(id)?.name ?? '', {
      onClose: () => this.selectShop(null),
      onZone: (id) => this.selectZone(id, false),
    });
    this.shopsPanel = new ShopsPanel(pins.metas, (id) => zone(id)?.short ?? '', {
      onSelect: (id) => {
        this.selectShop(id, 'always');
        // pe telefon directorul acoperă harta: îl închidem ca zborul spre magazin să se vadă
        if (this.root.clientWidth <= 760) this.shopsPanel?.close();
      },
      onPreview: (id) => pins.setHover(id),
      onOpenChange: (open) => {
        this.toolbar?.setActive('locations', open);
        this.top?.setShopsOpen(open);
        this.root.classList.toggle('fv-shops-open', open);
        this.layoutCamera();
      },
      onPins: (on) => { pins.enabled = on; },
    });
    this.top?.shopsBtn?.setAttribute('aria-controls', this.shopsPanel.id);
    this.root.classList.toggle('fv-shops-rm', this.store.state.reducedMotion);
    this.ui.append(this.shopsPanel.root, this.shopCard.root);
  }

  /** deschide / închide codul QR „deschide pe telefon” (fără argument: comută) */
  toggleShareQR(open?: boolean) { this.shareQR?.toggle(open); }

  /** starea legăturii live (pentru teste și depanare) */
  get liveSync() {
    return { leader: this.syncLeader?.status ?? null, follower: this.syncFollower ? { status: this.syncFollower.status, lastAt: this.syncFollower.last?.at ?? null, n: this.syncFollower.last?.m.n ?? null } : null };
  }

  private startFollowing() {
    const badge = h('button', { class: 'fv-follow', type: 'button', title: 'Telefonul urmărește laptopul: start / stop și ora vin de acolo. Atinge ca să oprești urmărirea.' });
    this.followBadge = badge;
    const f = new SyncFollower(this.store, () => this.timeline);
    this.syncFollower = f;
    const show = (s: FollowerStatus) => {
      badge.dataset.state = s;
      badge.textContent = s === 'live' ? '● Live de pe laptop' : s === 'waiting' ? '◌ Aștept laptopul…' : s === 'lost' ? '◌ Legătură pierdută, reîncerc…' : s === 'connecting' ? '◌ Mă conectez la laptop…' : '○ Nu mai urmăresc laptopul';
    };
    f.onStatus = show;
    this.ls.on(badge, 'click', () => {
      if (f.status === 'off') f.start(); else { f.stop(); this.toast('Nu mai urmăresc laptopul: simularea de pe telefon e acum independentă. Atinge din nou ca să reiei.', 5000); }
    });
    this.ui.append(badge);
    f.start();
    show(f.status);
  }

  /** deschide / închide directorul „Magazine” */
  toggleShops(open?: boolean) {
    const p = this.shopsPanel; if (!p) return;
    if (open ?? !p.isOpen) p.open(this.top?.shopsBtn); else p.close();
  }

  /**
   * Selectează un magazin (id din geo.venues) sau niciunul: pinul pulsează, apare fișa, rândul din director se marchează.
   * `fly`: 'always' (din director) zboară spre magazin; 'far' (clic pe pin) doar dacă vederea e de departe.
   * Modul curent se păstrează (pe hartă, vederea rămâne de sus).
   */
  selectShop(id: number | null, fly: 'always' | 'far' | 'never' = 'never') {
    const meta = id === null ? null : this.shopPins?.meta(id) ?? null;
    this.selectedShop = meta ? meta.id : null;
    this.shopPins?.select(this.selectedShop);
    this.shopsPanel?.setSelected(this.selectedShop);
    this.shopCard?.show(meta);
    highlightStand(this.selectedShop);
    if (!meta || fly === 'never' || this.store.state.mode === 'ar') return;
    const cur = this.scene.rig.current();
    if (fly === 'far' && cur.distance <= 320) return;
    const st = this.store.state;
    const target = this.shopPins?.groundOf(meta.id) ?? new THREE.Vector3(meta.venue.at[0], 0, -meta.venue.at[1]);
    // destul de aproape cât să apară numele magazinelor din jur (sub 250 m)
    const distance = THREE.MathUtils.clamp(cur.distance, 90, 210);
    const polar = st.mode === 'map' ? 0.0001 : THREE.MathUtils.clamp(cur.polar, 0.55, 0.95);
    this.scene.rig.flyTo({ target, distance, polar }, 1.1, st.reducedMotion);
  }

  /** după randare: fișa magazinului urmărește pinul, numele apar la apropiere */
  private updateShopsOverlay(split: boolean, labels: boolean) {
    const pins = this.shopPins, card = this.shopCard, names = this.shopNames;
    if (!pins || !card || !names) return;
    const b = this.shopBounds;
    if (this.selectedShop !== null) {
      const meta = pins.meta(this.selectedShop);
      card.update(pins.screenPos(this.selectedShop), meta ? this.snaps.find((s) => s.id === meta.venue.zoneId) : undefined, b);
    }
    const rig = this.scene.rig;
    const near = rig.camera.position.distanceTo(rig.controls.target) < NAMES_DISTANCE;
    const f = this.scene.project(this.shopFocus.copy(rig.controls.target), this.shopFocus);
    names.update(pins, this.scene, { near, zoneLabels: labels && !split, avoid: card.rect(), focus: f, W: b.w, H: b.h });
  }

  /** semne de carte calculate din date (nu alese de mână ca „favorabile”) */
  private bookmarks(seed: number): Bookmark[] {
    const out: Bookmark[] = [];
    // FLOW: momentul se calculează din date (zona cu vârful cel mai mare), nu cazul ales pe replay-ul vechi
    const m = busiestMoment(this.replay, this.store.state.variant, seed);
    out.push({ step: m.rise, toStep: m.peak, zone: m.zone, label: `${this.zoneNames[m.zone] ?? m.zone} se umple · ${stepClock(m.rise).clock}–${stepClock(m.peak).clock}` });
    const run = this.replay.run(this.store.state.variant, seed);
    const peak = run.series.present.indexOf(Math.max(...run.series.present));
    out.push({ step: peak, label: `Vârful de prezență · ${stepClock(peak).label} · ${formatInt(run.series.present[peak])} persoane` });
    // FLOW: fără fluxuri în pachet (estimarea, ziua live, /api/sim/run fără od) plecările sunt 0: fără semnul acesta
    const maxDep = Math.max(...run.series.departures);
    if (maxDep > 0) {
      const dep = run.series.departures.indexOf(maxDep);
      out.push({ step: dep, label: `Cele mai multe plecări · ${stepClock(dep).label}` });
    }
    return out;
  }

  private goBookmark(b: Bookmark) {
    this.timeline.pause();
    this.timeline.setStep(b.step);
    if (b.zone) this.selectZone(b.zone, true);
    this.toast(b.label);
  }

  // ------------------------------------------------------------------ intrări
  private bindInput() {
    let down: { x: number; y: number; t: number } | null = null;
    this.ls.on(this.canvas, 'pointerdown', ((e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; }) as EventListener);
    this.ls.on(this.canvas, 'pointerup', ((e: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const r = this.canvas.getBoundingClientRect();
      // întâi pinii magazinelor (desenați deasupra scenei), apoi zonele
      const shop = this.shopPins?.pick(this.toFullView(e.clientX - r.left), e.clientY - r.top, e.pointerType === 'touch' ? 8 : 0) ?? null;
      if (shop !== null) { this.selectShop(shop, 'far'); return; }
      if (this.selectedShop !== null) this.selectShop(null);
      const id = this.scene.pick(e.clientX - r.left, e.clientY - r.top);
      this.selectZone(id, !!id);
    }) as EventListener);
    // pinul de sub mouse: cursor de clic și numele magazinului
    this.ls.on(this.canvas, 'pointermove', ((e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons || !this.shopPins) return;
      const r = this.canvas.getBoundingClientRect();
      const id = this.shopPins.pick(this.toFullView(e.clientX - r.left), e.clientY - r.top);
      this.shopPins.setHover(id);
      this.canvas.style.cursor = id !== null ? 'pointer' : '';
    }) as EventListener);
    this.ls.on(this.canvas, 'pointerleave', () => { this.shopPins?.setHover(null); this.canvas.style.cursor = ''; });
    this.ls.on(this.root, 'keydown', ((e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      const k = e.key;
      // FLOW: pasul și varianta le dă gazda; în estimare nu există comparație și prezentare
      if (this.options.controlled && [' ', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'a', 'A', 'b', 'B'].includes(k)) return;
      if (this.options.estimate && ['p', 'P', 'a', 'A', 'b', 'B'].includes(k)) return;
      if (k === ' ') { if ((e.target as HTMLElement | null)?.closest?.('button, [role="tab"], [role="switch"]')) return; e.preventDefault(); this.timeline.toggle(); }
      else if (k === 'ArrowRight') { e.preventDefault(); this.timeline.next(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); this.timeline.prev(); }
      else if (k === 'Home') this.timeline.setStep(0);
      else if (k === 'End') this.timeline.setStep(this.timeline.steps - 1);
      else if (k === 'a' || k === 'A') this.setVariant('A');
      else if (k === 'b' || k === 'B') this.setVariant('B');
      else if (k === 'm' || k === 'M') void this.setMode('map');
      else if (k === '3') void this.setMode('3d');
      else if (k === 'p' || k === 'P') this.togglePresentation();
      else if (k === 'r' || k === 'R') this.scene.rig.reset(this.store.state.mode === 'map' ? 'map' : '3d', this.store.state.reducedMotion);
      else if (k === '/') { e.preventDefault(); this.toggleShops(true); }
      else if (k === 'Escape') {
        // pe rând: directorul magazinelor, fișa magazinului, apoi comportamentul de până acum
        if (this.shopsPanel?.isOpen) this.shopsPanel.close();
        else if (this.selectedShop !== null) this.selectShop(null);
        else if (this.store.state.presentation) this.togglePresentation(false); else this.selectZone(null);
        this.top?.toggleSettings(false);
        this.shareQR?.close();
      }
    }) as EventListener);
    this.root.tabIndex = -1;
  }

  // ------------------------------------------------------------------ schimbări de stare
  private onChange(c: StateChange) {
    const k = new Set(c.keys);
    const st = c.state;
    if (k.has('quality')) {
      const q = this.qualityPreset(st.quality);
      this.scene.applyQuality(q);
      this.resize();
    }
    if (k.has('variant') && st.compare === 'off' && !st.reducedMotion) this.abBlend = 0; // pornește tranziția animată
    if (k.has('variant') || k.has('seed')) { this.loadMobility(); this.updateSpark(); }
    if (k.has('seed') || k.has('compare')) this.loadMobilityAB();
    // stratul de fluxuri pornit DUPĂ ce s-a constatat că datele lipsesc: același mesaj, nu un strat gol tăcut
    if (k.has('layers') && this.mobilitySettled && !this.mobility && (st.layers.movement || st.layers.recommendations) && !(c.prev?.layers.movement || c.prev?.layers.recommendations)) this.warnNoMobility();
    if (k.has('seed') || k.has('variant')) this.tlc?.setBookmarks(this.bookmarks(st.seed));
    if (k.has('step') || k.has('variant') || k.has('seed')) {
      this.refreshNumeric();
      if (k.has('step')) this.options.onStepChanged?.(st.step, stepClock(st.step).label);
    }
    if (k.has('debug')) { this.scene.debugGroup.visible = st.debug; this.root.classList.toggle('fv-debug', st.debug); }
    if (k.has('reducedMotion')) this.root.classList.toggle('fv-shops-rm', st.reducedMotion);
    if (k.has('compare')) {
      this.root.classList.toggle('fv-split', st.compare === 'split');
      this.resize();
      // fiecare jumătate are jumătate din lățime: depărtăm camera cât să încapă festivalul (fără a o apropia)
      if (st.compare === 'split') { const fd = this.scene.rig.fitDistance(this.root.clientWidth / 2, this.root.clientHeight); if (fd > this.scene.rig.current().distance) this.scene.rig.flyTo({ distance: fd, target: this.scene.rig.center.clone() }, 0.8, st.reducedMotion); }
      this.renderSplitTags();
    }
    if (k.has('selectedZone')) this.renderSplitTags();
    if (k.has('presentation')) this.root.classList.toggle('fv-presenting', st.presentation);
    if (k.has('selectedZone') || k.has('presentation')) requestAnimationFrame(() => this.layoutCamera());
    this.top?.sync();
    this.tlc?.sync();
  }

  /** recalculează instantaneul numeric al pasului întreg (o singură dată la schimbare) */
  private refreshNumeric() {
    const st = this.store.state;
    this.snaps = snapshot(this.replay, st.variant, st.seed, st.step, this.order);
    const present = this.replay.run(st.variant, st.seed).series.present[st.step];
    const crowded = this.snaps.filter((s) => s.level === 2).length;
    const alerts = st.variant === 'B' ? this.replay.activeAlerts('B', st.seed, st.step).length : 0;
    const meta: (Node | string)[] = [
      h('span', {}, 'În festival: ', h('b', {}, formatInt(present))),
      h('span', {}, 'Zone foarte aglomerate: ', h('b', {}, String(crowded))),
    ];
    if (st.variant === 'B' && !this.options.noAlerts) meta.push(h('span', {}, 'Alerte FLOW active: ', h('b', {}, String(alerts))));
    if (st.compare !== 'off') {
      const kA = this.replay.run('A', st.seed).kpi, kB = this.replay.run('B', st.seed).kpi;
      const d = (kB.crowdedPersonMin as number) - (kA.crowdedPersonMin as number);
      meta.push(h('span', { title: 'persoane-minute în zone ≥85%, toată ziua, același seed' }, 'Pers.-min aglomerate (zi) B − A: ', h('b', {}, `${formatSigned(d)} (${formatSigned((100 * d) / (kA.crowdedPersonMin as number), 1)}%)`)));
    }
    this.tlc?.setMeta(meta);
    this.renderSplitTags();
  }

  /** etichetele ecranului împărțit: varianta și, pentru zona selectată, cifrele reale ale pasului (A și B) */
  private renderSplitTags() {
    const st = this.store.state;
    const zi = st.selectedZone ? this.replay.zoneIndex(st.selectedZone) : -1;
    (['A', 'B'] as const).forEach((v, i) => {
      const el = this.splitTags[i]; if (!el) return;
      const parts: (Node | string)[] = [h('b', {}, v === 'A' ? 'A · Fără FLOW' : 'B · Cu FLOW')];
      if (zi >= 0) {
        const snap = snapshot(this.replay, v, st.seed, st.step, this.order).find((x) => x.id === st.selectedZone)!;
        parts.push(h('span', { class: 'fv-split-zone' }, ` · ${this.zoneNames[st.selectedZone!] ?? st.selectedZone} `),
          h('span', { class: 'fv-num' }, `${formatInt(snap.occupancy)} (${formatPct(snap.pct)}) ${STATUS_ICON[snap.level]} ${STATUS_LABEL[snap.level]}`));
      }
      el.replaceChildren(...parts);
    });
  }

  private updateSpark() {
    const st = this.store.state;
    this.tlc?.setSpark(this.replay.run(st.variant, st.seed).series.present, this.replay.manifest.people);
  }

  private loadMobility() {
    const st = this.store.state, key = `${st.variant}-${st.seed}`;
    if (this.mobilityFor === key) return;
    this.mobilityFor = key;
    this.mobility = null;
    this.mobilitySettled = false;
    void this.mobilityAdapter.get(st.variant, st.seed).then((m) => {
      if (this.mobilityFor !== key || this.destroyed) return;
      this.mobility = m;
      this.mobilitySettled = true;
      if (!m && (this.store.state.layers.movement || this.store.state.layers.recommendations)) this.warnNoMobility();
    });
  }

  /** în comparație: încarcă A și B pentru sămânța curentă (independente; adaptorul refolosește rularea deja încărcată) */
  private loadMobilityAB() {
    const st = this.store.state;
    if (st.compare === 'off' || !this.mobilityAdapter) return;
    const key = String(st.seed);
    if (this.mobilityABFor === key) return;
    this.mobilityABFor = key;
    this.mobilityAB = { A: null, B: null };
    for (const v of ['A', 'B'] as const) {
      void this.mobilityAdapter.get(v, st.seed).then((m) => {
        if (this.mobilityABFor !== key || this.destroyed) return;
        this.mobilityAB = { ...this.mobilityAB, [v]: m };
      });
    }
  }

  /**
   * Ecranul împărțit: x dintr-o jumătate → x-ul echivalent pe ecranul întreg al camerei orbitale (aceeași poziție și
   * același unghi vertical; între cadrele împărțite camera n-are decalaj de cadrare). Pentru alegerea pinilor de
   * magazin, care își calculează pozițiile pe ecranul întreg. Zonele se aleg direct cu camera jumătății (scene.pick).
   */
  private toFullView(x: number) {
    const sv = this.scene.splitViews();
    if (!sv) return x;
    // același unghi vertical: un punct la (x − x0) în jumătatea de lățime hw ↔ W/2 + (x − x0) − hw/2 pe ecranul întreg
    const v = x < sv.right.x0 ? sv.left : sv.right, W = this.canvas.clientWidth;
    return W / 2 + (x - v.x0) - (v.x1 - v.x0) / 2;
  }

  private warnNoMobility() {
    this.toast(`Fluxurile nu sunt disponibile: ${this.mobilityAdapter.lastError ?? 'date lipsă'}. Ocuparea pe zone rămâne afișată.`, 6000);
  }

  // ------------------------------------------------------------------ cadru
  private frame(dt: number, t: number) {
    const st = this.store.state;
    const stepChanged = this.timeline.tick(dt);
    if (stepChanged) this.tlc?.sync(); else if (st.playing) this.tlc?.syncPhase();
    const vs = this.timeline.visualStep;
    const split = st.compare === 'split' && st.mode !== 'ar';
    // ocuparea vizuală (interpolată) pentru desen; cifrele vin din this.snaps (pas întreg)
    visualOccupancy(this.replay, 'A', st.seed, vs, this.order, this.occA);
    visualOccupancy(this.replay, 'B', st.seed, vs, this.order, this.occB);
    if (this.abBlend < 1) this.abBlend = Math.min(1, this.abBlend + dt / 0.6);
    const from = st.variant === 'B' ? this.occA : this.occB, to = st.variant === 'B' ? this.occB : this.occA;
    const k = st.compare === 'off' ? easeInOut(this.abBlend) : 1;
    const occ = from.map((v, i) => v + (to[i] - v) * k);
    const caps = this.snaps.map((s) => s.capacity);
    const pct = occ.map((v, i) => occupancyPct(v, caps[i]));
    const level = this.snaps.map((s) => s.level);
    const alertZones = new Set<string>(st.variant === 'B' || split ? this.replay.activeAlerts('B', st.seed, st.step).map((a) => a.zoneId) : []);
    let diffPp: number[] | null = null;
    if (st.compare === 'diff') diffPp = this.occB.map((b, i) => occupancyPct(b, caps[i]) - occupancyPct(this.occA[i], caps[i]));
    let occB: number[] | undefined, pctB: number[] | undefined, levelB: StatusLevel[] | undefined;
    let occL = occ, pctL = pct, levelL = level;
    let sA: ZoneSnap[] | null = null, sB: ZoneSnap[] | null = null;
    if (split) {
      sA = snapshot(this.replay, 'A', st.seed, st.step, this.order); sB = snapshot(this.replay, 'B', st.seed, st.step, this.order);
      occL = this.occA.slice(); pctL = occL.map((v, i) => occupancyPct(v, caps[i])); levelL = sA.map((s) => s.level);
      occB = this.occB.slice(); pctB = occB.map((v, i) => occupancyPct(v, caps[i])); levelB = sB.map((s) => s.level);
    }
    // în AR, etichetele apar doar cât timp planșa e urmărită (altfel ar indica poziții nesigure);
    // în WebXR etichetele DOM nu se văd peste camera telefonului (sunt proiectate pentru camera obișnuită)
    const layers: LayerToggles = this.xr || (st.mode === 'ar' && this.ar?.active && !this.ar.tracking) ? { ...st.layers, labels: false } : st.layers;
    // ecranul împărțit: fluxurile A (stânga) și B (dreapta), fiecare din rularea lui de mobilitate, același timp de mișcare
    const replayAlertsB = st.variant === 'B' || split ? this.replay.activeAlerts('B', st.seed, st.step) : [];
    this.flows?.update({ mobility: split ? this.mobilityAB.A : this.mobility, step: st.step, phase: this.timeline.phase, time: this.crowdClock, show: layers.movement, showRec: layers.recommendations && st.variant === 'B' && !split, alertZones, replayAlerts: split ? [] : replayAlertsB, reducedMotion: st.reducedMotion, order: this.order });
    if (split && this.flows && !this.flowsB) this.flowsB = new FlowLayer(this.geo, this.scene.overlay);
    const panelSeen = split && !!this.panel?.root.classList.contains('fv-open');
    if (panelSeen !== this.splitPanelSeen) { this.splitPanelSeen = panelSeen; this.layoutCamera(); }
    this.flowsB?.update({ mobility: this.mobilityAB.B, step: st.step, phase: this.timeline.phase, time: this.crowdClock, show: split && layers.movement, showRec: split && layers.recommendations, alertZones, replayAlerts: replayAlertsB, reducedMotion: st.reducedMotion, order: this.order });
    const halfVis = split && this.flows && this.flowsB ? { A: [this.flows.group.visible, this.flows.recGroup.visible], B: [this.flowsB.group.visible, this.flowsB.recGroup.visible] } : null;
    const beforeHalf = halfVis ? (side: 'A' | 'B') => {
      const a = side === 'A';
      this.flows!.group.visible = a && halfVis.A[0]; this.flows!.recGroup.visible = a && halfVis.A[1];
      this.flowsB!.group.visible = !a && halfVis.B[0]; this.flowsB!.recGroup.visible = !a && halfVis.B[1];
    } : undefined;
    this.spatial?.update(occ, caps, layers.spatialHeatmap && !split, st.heatmapOpacity);
    this.shopPins?.beforeRender(t, { mode: st.mode, split, reducedMotion: st.reducedMotion });
    if (this.ar?.active) this.ar.frame(dt, t, { crowdTime: this.crowdClock, occVisual: occL, pctVisual: pctL, level: levelL, diffPp, selected: st.selectedZone, layers, heatOpacity: st.heatmapOpacity, alertZones, reducedMotion: st.reducedMotion, split: false });
    else this.scene.frame(dt, t, { occVisual: occL, pctVisual: pctL, level: levelL, occVisualB: occB, pctVisualB: pctB, levelB, diffPp, selected: st.selectedZone, layers, heatOpacity: st.heatmapOpacity, alertZones, reducedMotion: st.reducedMotion, split, crowdTime: this.crowdClock, beforeHalf });
    // ecranul împărțit: etichetele pe fiecare jumătate (scene.splitViews), cu instantaneele A și B; alertele doar pe B
    this.labels?.update(this.scene, this.snaps, st.selectedZone, layers.recommendations && st.variant === 'B' ? alertZones : new Set(), layers.labels, st.debug, split && sA && sB ? { A: sA, B: sB } : null);
    if (!this.xr) this.updateShopsOverlay(split, layers.labels);
    this.panel?.render(st.selectedZone, { estimate: this.options.estimate, noAlerts: this.options.noAlerts, replay: this.replay, forecast: this.forecast, mobility: this.mobility, mobilityError: this.mobilityAdapter.lastError, order: this.order, zoneNames: this.zoneNames, variant: st.variant, seed: st.seed, step: st.step, mobilityAB: st.compare === 'off' ? undefined : this.mobilityAB, compare: st.compare });
    this.legend?.render({ personsPerParticle: this.scene.crowd.personsPerParticle, layers, compare: st.compare, variant: st.variant, mode: st.mode });
    this.presentation?.frame(dt);
    // busola: nordul geografic față de cameră
    const az = this.scene.rig.current().azimuth;
    this.compassArrow.style.transform = `rotate(${(-az * 180) / Math.PI}deg)`;
    this.measure(dt);
  }

  private measure(dt: number) {
    const a = this.fpsAcc; a.n++; a.t += dt;
    if (a.t >= 1) {
      this.metrics.fps = a.n / a.t; this.metrics.frameMs = (1000 * a.t) / a.n;
      if (!this.metrics.interactiveMs) this.metrics.interactiveMs = performance.now() - this.metrics.startedAt;
      // AUTO: coboară o treaptă dacă FPS < 30 trei secunde la rând (nu în WebXR: acolo cadența e a camerei, ~30/s)
      if (this.store.state.quality === 'auto' && !this.xr) {
        a.low = this.metrics.fps < 30 ? a.low + 1 : 0;
        if (a.low >= 3 && this.scene.quality.name !== 'low') {
          const next = this.scene.quality.name === 'high' ? PRESETS.medium : PRESETS.low;
          this.scene.applyQuality(next); this.resize(); a.low = 0;
          this.toast(`Calitatea automată a coborât la ${next.name === 'medium' ? 'medie' : 'scăzută'} (FPS măsurat sub 30).`);
        }
      }
      if (this.store.state.debug) {
        const s = this.scene.stats();
        this.statsEl.textContent = `FPS ${this.metrics.fps.toFixed(1)} · ${this.metrics.frameMs.toFixed(1)} ms\ndraw calls ${s.drawCalls} · triunghiuri ${formatInt(s.triangles)}\nparticule ${formatInt(s.visibleParticles)} / ${formatInt(s.particles)} (1 ≈ ${s.personsPerParticle} pers.)\ngeometrii ${s.geometries} · texturi ${s.textures}\ndate ${this.metrics.dataLoadedMs.toFixed(0)} ms · interactiv ${this.metrics.interactiveMs.toFixed(0)} ms\ncalitate ${this.scene.quality.name} · DPR ${this.scene.renderer.getPixelRatio()}\nGPU ${this.metrics.gpu}`;
      }
      a.n = 0; a.t = 0;
    }
  }

  private resize() {
    if (!this.scene) return;
    const r = this.root.getBoundingClientRect();
    // înălțimea reală a timeline-ului: panourile de pe telefon se așază deasupra lui
    if (this.tlc) this.root.style.setProperty('--fv-tl-h', `${Math.round(this.tlc.root.getBoundingClientRect().height)}px`);
    this.scene.resize(r.width, r.height);
    this.ar?.resize(r.width, r.height);
    this.layoutCamera();
  }

  /**
   * Spațiul liber pentru festival: bara de sus și timeline-ul sunt margini fixe (încadrarea de pornire);
   * panoul deschis mută lin centrul imaginii (în dreapta pe desktop, deasupra foii de jos pe telefon).
   */
  private layoutCamera(instant = false) {
    if (!this.scene || !this.tlc || !this.panel || !this.top) return;
    const st = this.store.state;
    const root = this.root.getBoundingClientRect();
    const mobile = root.width <= 760;
    const tl = this.tlc.root.getBoundingClientRect();
    const tlH = st.presentation || this.options.controlled ? 0 : Math.max(0, root.bottom - tl.top); // FLOW: bara ascunsă
    const panelOpen = !!st.selectedZone && !st.presentation && st.compare !== 'split';
    const pr = this.panel.root.getBoundingClientRect();
    let fit: Insets, shift: Insets;
    if (mobile) {
      const modes = this.top.modes.getBoundingClientRect();
      const top = Math.max(0, modes.bottom - root.top) + 6;
      fit = { t: top, r: 0, b: tlH + 8, l: 0 };
      // panoul extins nu împinge festivalul sub bara de sus: rămân cel puțin 180 px liberi
      shift = { ...fit, b: Math.min(fit.b + (panelOpen ? pr.height + 12 : 0), Math.max(fit.b, root.height - fit.t - 180)) };
    } else {
      // Obsidian: marginile reale ale cadrului, măsurate (bara de sus, bara de unelte din stânga), nu valori fixe
      const topEls = [this.top.brand, this.top.modes, this.top.right].filter(Boolean) as HTMLElement[];
      const topBottom = topEls.reduce((m, el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top - root.top < 120 ? Math.max(m, r.bottom - root.top) : m; }, 0);
      const tb = this.toolbar && !st.presentation ? this.toolbar.root.getBoundingClientRect() : null;
      const toolL = tb && tb.width > 0 ? Math.max(0, tb.right - root.left) + 8 : 0;
      // în prezentare bara de sus (cu insigna REPLAY) rămâne vizibilă: festivalul stă sub ea
      fit = { t: st.presentation ? (topBottom > 0 ? topBottom + 8 : 0) : Math.max(56, topBottom + 8), r: 0, b: tlH + 8, l: 0 };
      // directorul „Magazine” deschis (stânga) mută și el centrul imaginii
      const shopsOpen = !!this.shopsPanel?.isOpen && !st.presentation;
      const shopsR = shopsOpen ? this.shopsPanel!.root.getBoundingClientRect().right - root.left + 14 : 0;
      shift = { ...fit, r: panelOpen ? Math.max(0, root.right - pr.left) + 14 : 0, l: Math.max(toolL, shopsR) };
    }
    this.scene.rig.setInsets(fit, shift, instant);
    // zona selectată rămâne vizibilă când se deschide inspectorul (dacă ar ajunge sub panou, camera merge la ea)
    if (panelOpen && !this.wasPanelOpen && st.selectedZone && !st.presentation) {
      const id = st.selectedZone;
      // prima deschidere (zona implicită de la pornire) păstrează vederea de ansamblu
      const first = !this.panelOpenedOnce; this.panelOpenedOnce = true;
      if (!first) setTimeout(() => { if (this.store.state.selectedZone === id && !this.destroyed) this.ensureZoneVisible(id); }, 380);
    }
    this.wasPanelOpen = panelOpen;
    // ecranul împărțit pe desktop: inspectorul deschis își ia lățimea, jumătățile A | B împart doar restul
    // (offsetLeft: poziția finală, fără animația de intrare a panoului); separatorul și eticheta B urmează
    const pEl = this.panel.root;
    const splitOpen = st.compare === 'split' && !mobile && !st.presentation && pEl.classList.contains('fv-open') && pEl.offsetWidth > 0;
    const inset = splitOpen ? Math.max(0, root.width - pEl.offsetLeft) + 12 : 0;
    this.scene.setSplitInset(inset);
    const half = (root.width - inset) / 2;
    const divider = this.root.querySelector<HTMLElement>('.fv-split-divider');
    if (divider) divider.style.left = inset ? `${half}px` : '';
    if (this.splitTags[1]) this.splitTags[1].style.left = inset ? `${half + 14}px` : 'calc(50% + 14px)';
    // spațiul în care stă fișa magazinului (sub bara de sus, deasupra timeline-ului)
    this.shopBounds = { w: root.width, h: root.height, top: fit.t + 6, bottom: root.height - tlH - 8 };
  }

  toast(msg: string, ms = 3600) {
    this.toastEl.textContent = msg; this.toastEl.style.display = '';
    this.root.classList.add('fv-toasting');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toastEl.style.display = 'none'; this.root.classList.remove('fv-toasting'); }, ms);
  }

  private showError(e: Error) {
    this.root.querySelector('.fv-loading')?.remove();
    this.root.append(h('div', { class: 'fv-error', role: 'alert' }, h('div', { class: 'fv-glass' },
      h('h3', {}, 'Datele nu au putut fi încărcate'),
      h('p', {}, 'FLOW Vision nu afișează date înlocuitoare. Verificați fișierele din public/data și reîncărcați pagina.'),
      h('pre', {}, String(e.message ?? e)))));
  }

  // ------------------------------------------------------------------ API public
  get state(): Readonly<SceneState> { return this.store.state; }
  setVariant(v: Variant) { this.store.set({ variant: v }); }
  setSeed(seed: number) { if (!this.replay.seeds.includes(seed)) throw new Error(`seed necunoscut: ${seed}`); this.store.set({ seed }); }
  setStep(step: number) { this.timeline.setStep(step); }
  /**
   * FLOW: datele noi pe loc, fără să refacă scena (ziua live, la fiecare pas). `knownSteps`: câți pași sunt cunoscuți;
   * de acolo rândurile sunt goale și nu se arată (pasul îl ține gazda sub ei).
   */
  updateData(provider: ReplayDataProvider, knownSteps = provider.steps) {
    this.replay = provider;
    this.knownSteps = knownSteps;
    this.refreshNumeric();
    this.updateSpark();
  }
  setLayers(layers: Partial<LayerToggles>) { this.store.set({ layers: { ...this.store.state.layers, ...layers } }); }
  setCompare(compare: SceneState['compare']) { this.store.set({ compare }); }
  setQuality(quality: Quality) { this.store.set({ quality }); }
  play() { this.timeline.play(); }
  pause() { this.timeline.pause(); }

  selectZone(id: string | null, focus = false) {
    this.store.set({ selectedZone: id });
    this.options.onZoneSelected?.(id);
    if (id && focus) this.focusZone(id);
  }

  /** zona e în afara spațiului liber al hărții (sub inspector, bara de sus sau bara de redare)? atunci camera merge la ea */
  private ensureZoneVisible(id: string) {
    if (!this.scene || this.store.state.mode === 'ar') return;
    const z = this.geo.zones.find((x) => x.id === id); if (!z) return;
    const p = new THREE.Vector3(z.center[0], 0, -z.center[1]).project(this.scene.activeCamera);
    const root = this.root.getBoundingClientRect();
    const x = (p.x + 1) / 2 * root.width, y = (1 - p.y) / 2 * root.height;
    const free = { l: 0, t: 0, r: root.width, b: root.height };
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-fv-occlude]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      const L = r.left - root.left, R = r.right - root.left, T = r.top - root.top, B = r.bottom - root.top;
      const W = R - L, H = B - T;
      if (L > root.width * 0.55) free.r = Math.min(free.r, L); // panou în dreapta
      else if (R < root.width * 0.3 && (H > root.height * 0.3 || W < 80)) free.l = Math.max(free.l, R); // bară verticală în stânga (și bara îngustă de unelte)
      else if (T < root.height * 0.2 && B < root.height * 0.3 && H < 90) free.t = Math.max(free.t, B); // bara de sus (joasă)
      else if (B > root.height * 0.75 && T > root.height * 0.5) free.b = Math.min(free.b, T); // bara de jos
    }
    const m = 24;
    if (p.z > 1 || x < free.l + m || x > free.r - m || y < free.t + m || y > free.b - m) {
      // doar deplasare spre zonă, fără apropiere: vederea de ansamblu rămâne
      const cur = this.scene.rig.current();
      const target = new THREE.Vector3(z.center[0], 0, -z.center[1]);
      this.scene.rig.flyTo({ target, distance: cur.distance, polar: cur.polar }, 0.9, this.store.state.reducedMotion);
    }
  }

  focusZone(id: string, instant = false) {
    const z = this.geo.zones.find((x) => x.id === id); if (!z) return;
    const cur = this.scene.rig.current();
    const target = new THREE.Vector3(z.center[0], 0, -z.center[1]);
    const dist = Math.max(260, Math.sqrt(z.m2) * 2.6);
    this.scene.rig.flyTo({ target, distance: Math.min(cur.distance, dist) < 120 ? dist : dist, polar: this.store.state.mode === 'map' ? 0.0001 : Math.min(cur.polar, 0.95) }, instant ? 0 : 1.1, this.store.state.reducedMotion);
  }

  async setMode(mode: Mode) {
    const st = this.store.state;
    if (mode === st.mode) return;
    if (mode === 'ar') { await this.enterAR(); return; }
    if (st.mode === 'ar') this.exitAR();
    this.store.set({ mode });
    this.scene.rig.setMode(mode, st.reducedMotion);
    this.options.onModeChanged?.(mode);
  }

  async enterAR() {
    try {
      if (!this.ar) { const mod = await import('../ar/ar-controller'); this.ar = new mod.ARController(this); }
      this.store.set({ mode: 'ar' });
      this.options.onModeChanged?.('ar');
      await this.ar.open();
    } catch (e) {
      this.toast(`AR indisponibil: ${(e as Error).message}. Modul 3D rămâne activ.`, 6000);
      this.store.set({ mode: '3d' });
    }
  }

  exitAR() {
    this.ar?.close();
    // apelat direct (API public): camera revine și ea în 3D, nu rămâne în modul anterior
    if (this.store.state.mode === 'ar') { this.store.set({ mode: '3d' }); this.scene.rig.setMode('3d', this.store.state.reducedMotion); this.options.onModeChanged?.('3d'); }
    this.resize();
  }

  /**
   * Cârlig pentru WebXR („AR pe masă”, src/ar/xr-table.ts). `true`: bucla proprie se oprește și cadrele se cer din
   * bucla sesiunii XR prin `xrFrame`; etichetele DOM și numele magazinelor nu se mai calculează (nu se văd peste
   * camera telefonului), iar calitatea AUTO nu mai coboară. `false`: bucla proprie pornește din nou.
   * În afara XR nu schimbă nimic.
   */
  setExternalLoop(on: boolean) {
    if (on === this.xr) return;
    this.xr = on;
    if (on) this.loop.stop();
    else if (!this.destroyed && !document.hidden) this.loop.start();
  }

  get externalLoop() { return this.xr; }

  /** un cadru complet (timeline, ocupare, straturi, scenă), cerut din bucla WebXR; `dt` în secunde */
  xrFrame(dt: number) {
    if (!this.xr || this.destroyed || !this.scene) return;
    this.frame(dt, (this.clock += dt));
  }

  togglePresentation(on?: boolean) {
    const v = on ?? !this.store.state.presentation;
    this.store.set({ presentation: v });
    if (v) this.presentation?.start(); else this.presentation?.stop();
  }

  resetApp() {
    this.presentation?.stop();
    this.selectShop(null);
    this.shopsPanel?.close();
    const init = initialState({ reducedMotion: this.store.state.reducedMotion });
    this.timeline.phase = 0;
    // FLOW: seed-ul rămâne al datelor; cu gazda, și pasul și varianta rămân ale ei
    const cur = this.store.state;
    const kept = this.options.controlled ? { step: cur.step, variant: cur.variant } : {};
    this.store.set({ ...init, seed: cur.seed, ...kept, mode: cur.mode === 'ar' ? 'ar' : '3d' });
    this.scene.rig.reset('3d', init.reducedMotion);
    this.toast('Aplicația a revenit la setările inițiale.');
  }

  resize_() { this.resize(); }

  /** eliberează tot: bucla, ascultătorii, resursele WebGL, camera AR, observatorii (T20) */
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loop.stop();
    this.ar?.dispose(); this.ar = null;
    this.presentation?.stop();
    this.ls.clear();
    for (const u of this.unsub) u();
    this.store.events.clear();
    this.resizeObs?.disconnect();
    clearTimeout(this.toastTimer);
    this.labels?.dispose(); this.tlc?.dispose(); this.top?.dispose(); this.panel?.dispose(); this.legend?.dispose();
    this.shopsPanel?.dispose(); this.shopCard?.dispose(); this.shopNames?.dispose(); this.shareQR?.dispose(); this.toolbar?.dispose(); this.syncLeader?.stop(); this.syncFollower?.stop(); this.followBadge?.remove();
    this.flows?.dispose(); this.flowsB?.dispose(); this.spatial?.dispose();
    this.shopPins?.dispose(); // geometrii, materiale și atlasul pinilor, înainte de eliberarea contextului WebGL
    if (this.selectedShop !== null) highlightStand(null); // altfel o montare nouă ar porni cu standul aprins
    this.scene?.dispose();
    this.root.remove();
  }
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
