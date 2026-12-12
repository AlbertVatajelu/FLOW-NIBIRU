// Harta demo-ului live și a telefonului (/live, /p). Zonele sunt cele 14 din simularea pe zile (shared/world.ts);
// scara rămâne 0,503 m pe unitate (diferența de 0,5 a simulării pe zile e cerută, 08a).
import { nearestHelp, snap, walk } from './paths';
import type { Point, RouteView, Vibe, ZoneDef, ZoneId } from './types';
import { AREAS, AREA_M2, type Cat } from './world';

export const MAP = { w: 2000, h: 1050, frame: { x0: 740, x1: 1890, y0: 170, y1: 1060 } };
export const M_PER_UNIT = 0.503;
export const WALK_M_PER_MIN = 75;

// Ordinea = ordinea din AREAS (indexul zonei în simulare).
export const ZONES: ZoneDef[] = AREAS.map((a) => ({
  id: a.id,
  name: a.name,
  short: a.short,
  x: a.x + a.w / 2,
  y: a.y + a.h / 2,
  w: a.w,
  h: a.h,
  r: Math.min(a.w, a.h) / 2,
  cap: a.cap,
  m2: AREA_M2[a.id],
  labelDir: 'center',
}));

export const zoneById = (id: ZoneId): ZoneDef => ZONES.find((z) => z.id === id)!;
export const inZone = (z: ZoneDef, x: number, y: number) => Math.abs(x - z.x) <= z.w / 2 && Math.abs(y - z.y) <= z.h / 2;

export const VIBES: { id: Vibe; label: string; hint: string }[] = [
  { id: 'pop', label: 'Pop & Latino', hint: 'Concerte, refrene, dans' },
  { id: 'party', label: 'Petrecere', hint: 'Muzică live la masă, baruri' },
  { id: 'relax', label: 'Relax', hint: 'Ritm lent, familie' },
  { id: 'adrenalina', label: 'Adrenalină', hint: 'Atracții și senzații tari' },
];

// Ce categorii de locuri se potrivesc fiecărui vibe (recomandarea de pe telefon).
export const VIBE_CATS: Record<Vibe, Cat[]> = {
  pop: ['scena', 'music'],
  party: ['cafe', 'music', 'partener'],
  relax: ['experienta', 'food', 'cafe'],
  adrenalina: ['experienta', 'sport'],
};

export const publicMessage = (zoneName: string) =>
  `${zoneName} se aglomerează. Dacă vrei mai mult spațiu, ai alternative libere la câteva minute de mers.`;
export const EMERGENCY_MESSAGE =
  'Urmează indicațiile organizatorilor și ale personalului de pe teren. Ofertele sunt suspendate.';

const at = (id: ZoneId): Point => [zoneById(id).x, zoneById(id).y];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts: Point[]) => pts.reduce((sum, p, i) => (i ? sum + dist(pts[i - 1], p) : 0), 0);
const walkMinutes = (units: number) => Math.ceil((units * M_PER_UNIT) / WALK_M_PER_MIN); // fără minimul 1

// Drumul pe alei între două puncte, cu capetele legate de alee. Nu sunt trasee verificate pe teren.
export function routeFrom(from: Point, fromZone: ZoneId, to: Point, toZone: ZoneId): RouteView {
  const points = [from, ...walk(from, to).points, to];
  return { from: fromZone, to: toZone, points, walkMin: Math.max(1, walkMinutes(lengthOf(points))) };
}

// Între centrele a două zone (exemplul de pe Acasă).
const routes = new Map<string, RouteView>();
export function routeBetween(from: ZoneId, to: ZoneId): RouteView | null {
  if (from === to) return null;
  const key = `${from}>${to}`;
  if (!routes.has(key)) routes.set(key, routeFrom(at(from), from, at(to), to));
  return routes.get(key)!;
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
