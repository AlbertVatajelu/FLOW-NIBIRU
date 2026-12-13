/** Tipurile comune ale FLOW Vision. Coordonate: vezi docs/COORDONATE.md. */

export type Variant = 'A' | 'B';
export type Mode = 'map' | '3d' | 'ar';
export type Quality = 'low' | 'medium' | 'high' | 'auto';
export type CompareMode = 'off' | 'split' | 'diff';
/** 0 = Liber (<60%), 1 = Aglomerat (60–85%), 2 = Foarte aglomerat (≥85%) */
export type StatusLevel = 0 | 1 | 2;

/** [E, N] în metri locali față de 43.9643 N, 28.6431 E */
export type M2 = [number, number];

export interface LayerToggles {
  occupancy: boolean;
  crowd: boolean;
  movement: boolean;
  recommendations: boolean;
  buildings: boolean;
  paths: boolean;
  labels: boolean;
  heatmap: boolean;
  spatialHeatmap: boolean;
  forecast: boolean;
}

export const DEFAULT_LAYERS: LayerToggles = {
  occupancy: true,
  crowd: true,
  movement: false,
  recommendations: false,
  buildings: true,
  paths: true,
  labels: true,
  heatmap: false,
  spatialHeatmap: false,
  forecast: false,
};

/** Starea canonică a scenei: toate modurile (Hartă, 3D, AR) o consumă pe aceasta. */
export interface SceneState {
  mode: Mode;
  scenario: string;
  seed: number;
  variant: Variant;
  compare: CompareMode;
  /** pasul numeric autoritar (0…131) */
  step: number;
  playing: boolean;
  /** pași de simulare pe secundă la redare */
  speed: number;
  selectedZone: string | null;
  layers: LayerToggles;
  heatmapOpacity: number;
  quality: Quality;
  debug: boolean;
  presentation: boolean;
  reducedMotion: boolean;
}

export interface ZoneGeo {
  index: number;
  id: string;
  name: string;
  short: string;
  m2: number;
  m2Useful: number;
  capCsv: number;
  rectUnits: [number, number][];
  quad: M2[];
  center: M2;
}

export interface Shape { id: number; name: string; closed: boolean; pts: M2[] }

export interface Facility { name: string; kind: string; at: M2; w: number; d: number; angleDeg: number }

/** Dreptunghi de pe harta oficială (stand, pavilion), măsurat automat; colțuri în metri */
export interface OfficialShape { quad: M2[]; at: M2; areaM2: number; color: string }

/** Grupul din legenda hărții oficiale NIBIRU 2026 */
export type OfficialGroup = 'locatii' | 'experiente' | 'sport' | 'music' | 'food' | 'cafe' | 'fashion' | 'parteneri' | 'bar';

export interface Venue {
  id: number; name: string; cat: string; units: [number, number]; at: M2; zoneIndex: number; zoneId: string;
  /** codul de pe harta oficială: „1”–„56” (Food Corner + Cafenea/Bar), „1”–„27” (Fashion Street), „A”–„Y” (Parteneri),
   *  „A”–„V” (Locații, Experiențe, Sport, Music Spot); lipsește pentru barurile generice („Bar 1”…) */
  code?: string;
  /** grupul din legenda oficială */
  group?: OfficialGroup;
  /** culoarea pinului de pe harta oficială: mov (Food, Cafenea, Locații…) sau magenta (Fashion, Parteneri) */
  pin?: 'mov' | 'magenta';
  /** numele exact din legenda oficială */
  officialName?: string;
}

export interface GeoData {
  format: string;
  units: string;
  attribution: string;
  outline: Shape;
  fences: Shape[];
  alleys: Shape[];
  plazas: Shape[];
  lawns: Shape[];
  beaches: Shape[];
  coast: Shape[];
  pier: Shape[];
  wreck: Shape[];
  ruins: Shape[];
  parking: Shape[];
  camping: Shape[];
  roads: Shape[];
  rail: Shape[];
  platform: Shape[];
  houses: Shape[];
  entrances: { name: string; at: M2 }[];
  facilities: Facility[];
  facilitiesSource: string;
  zones: ZoneGeo[];
  venues: Venue[];
  /** formele dreptunghiulare de pe harta oficială (opțional: geo.json mai vechi nu le au) */
  shapes?: OfficialShape[];
  shapesSource?: string;
  walk: { note: string; nodes: M2[]; edges: [number, number][] };
}

export interface MobilityRun {
  format: string;
  dataKind: 'SYNTHETIC';
  mode: 'REPLAY';
  source: string;
  variant: Variant;
  seed: number;
  zones: string[];
  odLabels: string[];
  outsideMeaning: string;
  /** [pas][origine 0..14][destinație 0..14]; indexul 14 = OUTSIDE */
  odPerStep: number[][][];
  flows: { inflowEntries: number[][]; inflowMoves: number[][]; outflowMoves: number[][]; outflowDepartures: number[][]; intraZoneMoves: number[][] };
  /** doar B: deciziile de redirecționare și câți au urmat recomandarea, pe [pas][zona de origine] */
  redirect: { decisions: number[][]; chosen: number[][] } | null;
  limitations: string[];
}
