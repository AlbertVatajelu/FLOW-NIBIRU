// Scenariul demo-ului live (07 §1–§2; textele: 12 §S1). Densitățile, pragurile și sponsorul sunt DEMO.
import { nearestHelp, snap, walk } from './paths';
import type { Option, Phase, Point, RouteView, Vibe, ZoneDef, ZoneId } from './types';

export const MAP = { w: 2000, h: 1050, frame: { x0: 740, x1: 1890, y0: 170, y1: 1060 } };
export const M_PER_UNIT = 0.503;
export const WALK_M_PER_MIN = 75;

// Ordinea contează.
export const ZONES: ZoneDef[] = [
  { id: 'arena', name: 'NIBIRU Arena', short: 'Arena', x: 1345, y: 860, r: 95, cap: 26000, m2: 17496, labelDir: 'center' },
  { id: 'beraria', name: 'Berăria NIBIRU', short: 'Berăria', x: 925, y: 385, r: 62, cap: 3000, m2: 5994, labelDir: 'bottom' },
  { id: 'center', name: 'Center Stage', short: 'Center Stage', x: 1690, y: 345, r: 78, cap: 10000, m2: 11304, labelDir: 'bottom' },
  { id: 'parc', name: 'Parcul de distracții', short: 'Parc distracții', x: 1075, y: 282, r: 66, cap: 4500, m2: 9243, labelDir: 'right' },
  { id: 'planete', name: 'Muzeul Planetelor', short: 'Muzeul Planetelor', x: 1085, y: 640, r: 115, cap: 14000, m2: 79200, labelDir: 'center' },
  { id: 'partners', name: 'Zona Partenerilor', short: 'Parteneri', x: 1118, y: 432, r: 52, cap: 9000, m2: 11124, labelDir: 'right' },
  { id: 'gate', name: 'Acces rapid', short: 'Acces', x: 1762, y: 930, r: 34, cap: 2500, m2: 5985, labelDir: 'left' },
];

export const zoneById = (id: ZoneId): ZoneDef => ZONES.find((z) => z.id === id)!;

export const APP_SHARE = 0.4;
export const HOT_ZONE: ZoneId = 'center';
export const EVENT = { name: 'Irina Rimes', time: '22:00', minute: 1320 };
export const DAY_LABEL = 'Joi, 15 iulie 2027';

export const VIBES: { id: Vibe; label: string; hint: string }[] = [
  { id: 'pop', label: 'Pop & Latino', hint: 'Concerte, refrene, dans' },
  { id: 'party', label: 'Petrecere', hint: 'Muzică live la masă, manele' },
  { id: 'relax', label: 'Relax', hint: 'Ritm lent, familie' },
  { id: 'adrenalina', label: 'Adrenalină', hint: 'Atracții și senzații tari' },
];

// Ordinea contează pentru alegerea pe reguli.
export const OPTIONS: Option[] = [
  { id: 'irina', name: 'Irina Rimes', kind: 'artist', zoneId: 'center', genre: 'pop românesc', vibes: ['pop'], time: '22:00 – 23:00' },
  { id: 'iuly', name: 'Iuly Neamțu', kind: 'artist', zoneId: 'beraria', genre: 'manele, petrecere live', vibes: ['party'], time: '22:00 – 00:00', note: 'Bilet de la 79 lei' },
  { id: 'galaxia', name: 'Galaxia Festival 2027', kind: 'artist', zoneId: 'arena', genre: 'pop latino, reggaeton', vibes: ['pop', 'party'], time: '16:00 – 03:00', note: 'Necesită bilet Galaxia. Line-up 15–18 iulie: Becky G, Lucenzo' },
  { id: 'roata', name: 'Roata Panoramică', kind: 'activity', zoneId: 'planete', genre: 'priveliște peste stațiune, ritm lent', vibes: ['relax'], time: 'deschis în demo' },
  { id: 'flytower', name: 'Fly Tower și Pendul', kind: 'activity', zoneId: 'parc', genre: 'atracții de adrenalină', vibes: ['adrenalina'], time: 'deschis în demo' },
  { id: 'planete', name: 'Muzeul Planetelor', kind: 'activity', zoneId: 'planete', genre: 'expoziție interactivă, liniște', vibes: ['relax'], time: 'deschis în demo' },
];

export const SPONSOR = { name: 'ZEST Bar', title: '-20% la orice băutură', zoneId: 'partners' as ZoneId };

export const PUBLIC_MESSAGE =
  'Center Stage se aglomerează înainte de Irina Rimes (22:00). Dacă vrei mai mult spațiu, ai alternative libere la câteva minute de mers.';
export const EMERGENCY_MESSAGE =
  'Urmează indicațiile organizatorilor și ale personalului de pe teren. Ofertele sunt suspendate.';

export const PHASES: Phase[] = ['idle', 'inflow', 'redirect', 'partners_busy', 'results'];
export const PHASE_INFO: Record<Phase, { clock: string; label: string }> = {
  idle: { clock: '21:30', label: 'Înainte de simulare' },
  inflow: { clock: '21:40', label: 'Publicul vine spre Center Stage' },
  redirect: { clock: '21:45', label: 'După decizia operatorului' },
  partners_busy: { clock: '21:52', label: 'Zona Partenerilor se aglomerează' },
  results: { clock: '22:05', label: 'Rezultatele scenariului' },
};

const at = (id: ZoneId): Point => [zoneById(id).x, zoneById(id).y];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts: Point[]) => pts.reduce((sum, p, i) => (i ? sum + dist(pts[i - 1], p) : 0), 0);
const walkMinutes = (units: number) => Math.ceil((units * M_PER_UNIT) / WALK_M_PER_MIN); // fără minimul 1

// Distanța de la un punct la un segment (capetele incluse).
function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

// Dacă nici plecarea, nici sosirea nu e Center Stage, aleile care trec la mai puțin de r + 10 unități
// de centrul lui costă de 8 ori mai mult, ca drumul să ocolească mulțimea.
const hot = zoneById(HOT_ZONE);
const aroundCrowd = (u: Point, v: Point) => (segmentDistance([hot.x, hot.y], u, v) < hot.r + 10 ? 8 : 1);

// Traseele (07 §1): din centrul zonei de plecare, pe alei (09 §2), până în centrul zonei de sosire.
// Nu sunt trasee verificate pe teren.
const routes = new Map<string, RouteView>();
export function routeBetween(from: ZoneId, to: ZoneId): RouteView | null {
  if (from === to) return null;
  const key = `${from}>${to}`;
  let route = routes.get(key);
  if (!route) {
    const avoid = from !== HOT_ZONE && to !== HOT_ZONE;
    const points = [at(from), ...walk(at(from), at(to), avoid ? aroundCrowd : undefined).points, at(to)];
    route = { from, to, points, walkMin: walkMinutes(lengthOf(points)) };
    routes.set(key, route);
  }
  return route;
}

// Cererea de ajutor (07 §6): punctul de ajutor cel mai apropiat de centrul zonei, pe alei;
// drumul = centrul zonei, apoi drumul pe alei; minutele socotesc și distanța de la centru la alee.
const helpRoutes = new Map<ZoneId, { point: string; route: RouteView }>();
export function helpRoute(zoneId: ZoneId): { point: string; route: RouteView } {
  let help = helpRoutes.get(zoneId);
  if (!help) {
    const near = nearestHelp(at(zoneId));
    const walkMin = walkMinutes(snap(at(zoneId)).d + near.length);
    help = { point: near.name, route: { from: zoneId, to: zoneId, points: [at(zoneId), ...near.points], walkMin } };
    helpRoutes.set(zoneId, help);
  }
  return help;
}
