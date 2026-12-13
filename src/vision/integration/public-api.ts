/**
 * API-ul public, independent de framework (brief §24):
 *   const fv = createFlowVision(container, { assetBaseUrl: '/flow-vision/', initialSeed: 2030, onZoneSelected });
 *   fv.setVariant('A'); fv.setStep(76); fv.focusZone('center'); fv.selectShop(21, true); fv.destroy();
 */
import { FlowVision, type FlowVisionOptions } from './FlowVision';
import type { LayerToggles, Mode, Quality, SceneState, Variant } from '../core/types';
import { ReplayDataProvider } from '../adapters/replay-adapter';

export interface FlowVisionHandle {
  readonly ready: Promise<void>;
  readonly state: Readonly<SceneState>;
  setData(provider: ReplayDataProvider): Promise<FlowVisionHandle>;
  /** FLOW: schimbă cifrele pe loc, fără să refacă scena (ziua live, la fiecare pas); `knownSteps` = pașii simulați deja */
  updateData(provider: ReplayDataProvider, knownSteps?: number): void;
  setVariant(v: Variant): void;
  setSeed(seed: number): void;
  setStep(step: number): void;
  setMode(mode: Mode): Promise<void>;
  setLayers(layers: Partial<LayerToggles>): void;
  setQuality(q: Quality): void;
  selectZone(id: string | null): void;
  focusZone(id: string): void;
  /** selectează un magazin (id din geo.venues) sau niciunul; `fly: true` zboară camera spre el */
  selectShop(id: number | null, fly?: boolean): void;
  /** deschide/închide directorul „Magazine” (fără argument: comută) */
  toggleShops(open?: boolean): void;
  /** deschide/închide codul QR care deschide același moment pe telefon (fără argument: comută) */
  toggleShareQR(open?: boolean): void;
  play(): void;
  pause(): void;
  enterAR(): Promise<void>;
  exitAR(): void;
  resize(): void;
  destroy(): void;
}

export function createFlowVision(container: HTMLElement, options: FlowVisionOptions = {}): FlowVisionHandle {
  let fv = new FlowVision(container, options);
  const handle: FlowVisionHandle = {
    get ready() { return fv.ready; },
    get state() { return fv.state; },
    /** schimbă furnizorul de date: reconstruiește modulul păstrând varianta, sămânța, pasul, modul și zona */
    async setData(provider) {
      const s = fv.state;
      fv.destroy();
      fv = new FlowVision(container, { ...options, dataProvider: provider, initialVariant: s.variant, initialSeed: s.seed, initialStep: s.step, initialMode: s.mode, initialZone: s.selectedZone, initialLayers: s.layers, intro: false });
      await fv.ready;
      return handle;
    },
    updateData: (p, n) => fv.updateData(p, n), // FLOW
    setVariant: (v) => fv.setVariant(v),
    setSeed: (s) => fv.setSeed(s),
    setStep: (s) => fv.setStep(s),
    setMode: (m) => fv.setMode(m),
    setLayers: (l) => fv.setLayers(l),
    setQuality: (q) => fv.setQuality(q),
    selectZone: (id) => fv.selectZone(id),
    focusZone: (id) => fv.focusZone(id),
    selectShop: (id, fly = false) => fv.selectShop(id, fly ? 'always' : 'never'),
    toggleShops: (open) => fv.toggleShops(open),
    toggleShareQR: (open) => fv.toggleShareQR(open),
    play: () => fv.play(),
    pause: () => fv.pause(),
    enterAR: () => fv.enterAR(),
    exitAR: () => fv.exitAR(),
    resize: () => fv.resize_(),
    destroy: () => fv.destroy(),
  };
  // doar în dezvoltare: acces la instanța internă pentru verificări din consolă (nu intră în API-ul public)
  if (import.meta.env?.DEV) Object.defineProperty(handle, '__internal', { get: () => fv, enumerable: false });
  return handle;
}

export { FlowVision, ReplayDataProvider };
export type { FlowVisionOptions };
