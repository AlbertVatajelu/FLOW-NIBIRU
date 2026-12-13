import { Emitter } from './events';
import { DEFAULT_LAYERS, type SceneState } from './types';

export type StateKey = keyof SceneState;
export interface StateChange { state: Readonly<SceneState>; prev: Readonly<SceneState>; keys: StateKey[] }

export function initialState(over: Partial<SceneState> = {}): SceneState {
  return {
    mode: '3d',
    scenario: 'festival',
    seed: 2030,
    variant: 'B',
    compare: 'off',
    step: 67,
    playing: false,
    speed: 2,
    selectedZone: 'center',
    layers: { ...DEFAULT_LAYERS },
    heatmapOpacity: 0.55,
    quality: 'auto',
    debug: false,
    presentation: false,
    reducedMotion: false,
    ...over,
    ...(over.layers ? { layers: { ...DEFAULT_LAYERS, ...over.layers } } : {}),
  };
}

/**
 * Magazinul unic de stare. Orice schimbare trece prin `set`, care emite o singură notificare cu cheile schimbate.
 * Comutarea modului (Hartă / 3D / AR) nu atinge varianta, sămânța, pasul, zona selectată sau straturile.
 */
export class Store {
  private s: SceneState;
  readonly events = new Emitter<{ change: StateChange }>();
  constructor(init: SceneState) { this.s = init; }
  get state(): Readonly<SceneState> { return this.s; }
  set(patch: Partial<SceneState>): void {
    const prev = this.s;
    const next = { ...prev, ...patch } as SceneState;
    if (patch.layers) next.layers = { ...prev.layers, ...patch.layers };
    const keys = (Object.keys(patch) as StateKey[]).filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
    if (!keys.length) return;
    this.s = next;
    this.events.emit('change', { state: next, prev, keys });
  }
  subscribe(fn: (c: StateChange) => void): () => void { return this.events.on('change', fn); }
}
