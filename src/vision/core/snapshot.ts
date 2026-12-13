/**
 * SINGURUL loc unde se calculează ocuparea afișată (procent, stare). UI-ul, etichetele, scena și AR-ul folosesc
 * aceste funcții; nimic altceva nu recalculează ocuparea.
 */
import type { ReplayDataProvider } from '../adapters/replay-adapter';
import type { StatusLevel, Variant } from './types';
import { occupancyPct, statusLevel } from './status';

export interface ZoneSnap { id: string; occupancy: number; capacity: number; pct: number; level: StatusLevel }

/** Leagă ordinea zonelor din geometrie de ordinea din manifest, DUPĂ ID (nu după poziția în listă). */
export function zoneOrder(replay: ReplayDataProvider, geoZoneIds: string[]): number[] {
  const order = geoZoneIds.map((id) => replay.zoneIndex(id));
  if (new Set(order).size !== order.length || order.length !== replay.zones.length) throw new Error('zonele din geometrie nu corespund unu-la-unu cu manifestul replay-ului');
  return order;
}

/** Instantaneul numeric autoritar al unui pas (întreg), în ordinea `order` (de regulă ordinea geometriei). */
export function snapshot(replay: ReplayDataProvider, variant: Variant, seed: number, step: number, order: number[]): ZoneSnap[] {
  const row = replay.occupancyRow(variant, seed, step);
  return order.map((mi) => {
    const z = replay.zones[mi];
    const occupancy = row[mi];
    const pct = occupancyPct(occupancy, z.capacityPersons);
    return { id: z.id, occupancy, capacity: z.capacityPersons, pct, level: statusLevel(pct) };
  });
}

/**
 * Ocuparea VIZUALĂ (interpolată liniar între două instantanee de 5 minute), folosită DOAR pentru desen
 * (particule, umpleri). Cifrele afișate vin din `snapshot` (pasul întreg). Vezi docs/TIMELINE.md.
 */
export function visualOccupancy(replay: ReplayDataProvider, variant: Variant, seed: number, visualStep: number, order: number[], out: number[] = []): number[] {
  const S = replay.steps;
  const s0 = Math.max(0, Math.min(S - 1, Math.floor(visualStep)));
  const s1 = Math.min(S - 1, s0 + 1);
  const t = Math.max(0, Math.min(1, visualStep - s0));
  const r0 = replay.occupancyRow(variant, seed, s0), r1 = replay.occupancyRow(variant, seed, s1);
  order.forEach((mi, i) => { out[i] = r0[mi] + (r1[mi] - r0[mi]) * t; });
  out.length = order.length;
  return out;
}

/**
 * FLOW: momentul de urmărit, calculat din date (nu ales de mână): zona cu procentul de vârf cel mai mare, pasul
 * vârfului și ultimul pas sub pragul „Aglomerat” dinaintea lui (0 dacă nu există).
 */
export function busiestMoment(replay: ReplayDataProvider, variant: Variant, seed: number) {
  const occ = replay.run(variant, seed).series.occupancy;
  let best = { zone: replay.zones[0].id, peak: 0, pct: -1, z: 0 };
  replay.zones.forEach((zn, z) => {
    occ.forEach((row, s) => {
      const pct = occupancyPct(row[z], zn.capacityPersons);
      if (pct > best.pct) best = { zone: zn.id, peak: s, pct, z };
    });
  });
  let rise = best.peak;
  while (rise > 0 && statusLevel(occupancyPct(occ[rise][best.z], replay.zones[best.z].capacityPersons)) > 0) rise--;
  return { zone: best.zone, rise, peak: best.peak };
}

/** Comparația pe zonă la același pas și aceeași sămânță: diferențe reale B − A. */
export function zoneDiff(replay: ReplayDataProvider, seed: number, step: number, zoneId: string) {
  const cap = replay.capacity(zoneId);
  const a = replay.occupancy('A', seed, zoneId, step), b = replay.occupancy('B', seed, zoneId, step);
  return { a, b, diff: b - a, pctA: occupancyPct(a, cap), pctB: occupancyPct(b, cap), ppDiff: occupancyPct(b, cap) - occupancyPct(a, cap), relPct: a > 0 ? (100 * (b - a)) / a : null };
}
