/**
 * Linkul „deschide pe telefon” (butonul QR): același moment al simulării, pe alt dispozitiv.
 * Parametrii sunt cei citiți la pornire (src/main.ts): mode, seed, step, v, plus zone (zona selectată) și
 * L (straturile diferite de cele implicite: „movement,~labels” = Fluxuri pornit, Etichete oprit).
 * Nu conține nimic personal: doar starea vizualizării.
 */
import { DEFAULT_LAYERS, type LayerToggles, type Mode, type Variant } from './types';

export interface ShareState { seed: number; step: number; variant: Variant; selectedZone: string | null; layers: LayerToggles }

/** pornirea aplicației din link (aceleași nume ca opțiunile FlowVision) */
export interface ShareStart {
  initialSeed?: number;
  initialStep?: number;
  initialVariant?: Variant;
  initialMode?: Mode;
  initialZone?: string | null;
  initialLayers?: Partial<LayerToggles>;
  /** `follow=1`: telefonul urmărește live laptopul (start / stop, pas), prin serverul local (src/integration/live-sync.ts) */
  follow?: boolean;
}

const LAYER_KEYS = Object.keys(DEFAULT_LAYERS) as (keyof LayerToggles)[];
const DEFAULT_ZONE = 'center';
const ZONE_RE = /^[A-Za-z0-9_-]{1,48}$/;

/** straturile diferite de cele implicite; prognoza nu se transmite (depinde de datele dispozitivului) */
export function encodeLayers(layers: LayerToggles): string {
  return LAYER_KEYS.filter((k) => k !== 'forecast' && layers[k] !== DEFAULT_LAYERS[k]).map((k) => (layers[k] ? k : `~${k}`)).join(',');
}

export function decodeLayers(s: string | null): Partial<LayerToggles> | undefined {
  if (!s) return undefined;
  const out: Partial<LayerToggles> = {};
  for (const raw of s.split(',')) {
    const off = raw.startsWith('~');
    const k = (off ? raw.slice(1) : raw) as keyof LayerToggles;
    if (k !== 'forecast' && LAYER_KEYS.includes(k)) out[k] = !off;
  }
  return Object.keys(out).length ? out : undefined;
}

export function shareParams(s: ShareState, mode: Mode = 'ar'): URLSearchParams {
  const p = new URLSearchParams();
  p.set('mode', mode);
  p.set('seed', String(s.seed));
  p.set('step', String(s.step));
  p.set('v', s.variant);
  if (s.selectedZone !== DEFAULT_ZONE) p.set('zone', s.selectedZone ?? 'none');
  const L = encodeLayers(s.layers);
  if (L) p.set('L', L);
  return p;
}

const int = (v: string | null, min: number, max: number) => {
  if (v === null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/** citirea linkului la pornire; valorile greșite sunt ignorate (aplicația pornește cu cele implicite) */
export function parseShareParams(search: string | URLSearchParams): ShareStart {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out: ShareStart = {};
  const seed = int(p.get('seed'), 0, 1_000_000_000); if (seed !== undefined) out.initialSeed = seed;
  const step = int(p.get('step'), 0, 10_000); if (step !== undefined) out.initialStep = step;
  const v = p.get('v'); if (v === 'A' || v === 'B') out.initialVariant = v;
  const m = p.get('mode'); if (m === 'map' || m === '3d' || m === 'ar') out.initialMode = m;
  const z = p.get('zone');
  if (z === 'none') out.initialZone = null; else if (z && ZONE_RE.test(z)) out.initialZone = z;
  const L = decodeLayers(p.get('L')); if (L) out.initialLayers = L;
  if (p.get('follow') === '1') out.follow = true;
  return out;
}

/** adresele care pe un telefon ar însemna telefonul însuși */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.localhost');
}

export interface ShareUrl { url: string | null; via: 'page' | 'lan' | 'none' }

/**
 * Adresa pe care o deschide telefonul. Pe o pagină publicată: adresa paginii. Pe localhost: adresa serverului
 * pentru telefon din rețeaua locală (`npm run dev:phone`), dacă e cunoscută; altfel nimic (un QR spre „localhost”
 * nu ar merge pe telefon).
 */
export function buildShareUrl(loc: { origin: string; pathname: string; hostname: string }, params: URLSearchParams, phoneOrigin?: string | null): ShareUrl {
  // „,” și „~” sunt permise în query: le lăsăm necodate, ca adresa (și codul QR) să fie mai scurte
  const q = params.toString().replace(/%2C/gi, ',').replace(/%7E/gi, '~');
  if (!isLocalHost(loc.hostname)) return { url: `${loc.origin}${loc.pathname}?${q}`, via: 'page' };
  if (phoneOrigin) return { url: `${phoneOrigin.replace(/\/+$/, '')}${loc.pathname}?${q}`, via: 'lan' };
  return { url: null, via: 'none' };
}
