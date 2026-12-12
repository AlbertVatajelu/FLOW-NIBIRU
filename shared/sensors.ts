// Senzorii simulați (08d §1; 05 §6). Parametrii sunt ipoteze de simulare, nu specificații de echipamente.
import { rnd } from './rnd';
import { AREAS } from './world';

// Ordinea canonică: bitul i din „surse” = sursa i.
export const SOURCE_IDS = ['porti', 'rfid', 'camere', 'wifi', 'aplicatie', 'case'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const SENSORS = {
  porti: { label: 'porți', ageSec: 5 },
  rfid: { label: 'RFID', ageSec: 5, zones: [] as string[] }, // opțional; pentru Arena și Central Stage: 'arena', 'center'
  camere: { label: 'camere', ageSec: 10, rel: 0.08, zones: ['arena', 'center', 'food_central'] },
  wifi: { label: 'Wi-Fi', ageSec: 60, factor: 0.7, rel: 0.25, fixed: 0.1 },
  aplicatie: { label: 'aplicație', ageSec: 120, sample: 0.15 },
  case: { label: 'case', ageSec: 60, rel: 0.4, fullShare: 0.9 },
};

// Ce primesc senzorii la un pas: oamenii pe zone, totalul exact de la porți, tranzacțiile și ritmul pe zonă.
export interface Truth {
  people: ArrayLike<number>;
  total: number;
  tx: ArrayLike<number>;
  txCap: ArrayLike<number>;
}

// O măsurătoare: valoarea (oameni, dispozitive, eșantion sau tranzacții) și eroarea relativă (0 = exactă).
export interface Obs {
  zone: number;
  source: SourceId;
  value: number;
  sigma: number;
}

const SALT = 0x5e45;

// Măsurătorile la pasul s, pe zone, în ordinea surselor (rfid, camere, wifi, aplicatie, case).
export function observe(truth: Truth, s: number, seed: number, noise: number, adoption: number): Obs[] {
  const sd = seed ^ SALT;
  const u = (a: number, k: number) => 2 * rnd(sd, a, 8 * s + k) - 1;
  const q = Math.min(SENSORS.aplicatie.sample, adoption);
  const out: Obs[] = [];
  AREAS.forEach((area, a) => {
    const n = truth.people[a];
    if (SENSORS.rfid.zones.includes(area.id)) out.push({ zone: a, source: 'rfid', value: n, sigma: 0 });
    if (SENSORS.camere.zones.includes(area.id)) {
      const r = SENSORS.camere.rel;
      out.push({ zone: a, source: 'camere', value: n * (1 + noise * r * u(a, 0)), sigma: (noise * r) / Math.sqrt(3) });
    }
    const W = SENSORS.wifi;
    const fixed = 1 + noise * W.fixed * (2 * rnd(sd, a, 1_000_000) - 1);
    out.push({
      zone: a,
      source: 'wifi',
      value: n * W.factor * fixed * (1 + noise * W.rel * u(a, 1)),
      sigma: (noise * Math.sqrt(W.rel ** 2 + W.fixed ** 2)) / Math.sqrt(3),
    });
    const z = u(a, 2) + u(a, 3) + u(a, 4);
    const k = Math.max(0, n * q + noise * Math.sqrt(n * q * (1 - q)) * z);
    if (k > 0) out.push({ zone: a, source: 'aplicatie', value: k, sigma: noise * Math.sqrt((1 - q) / k) });
    const tx = truth.tx[a];
    if (tx > 0 && tx < SENSORS.case.fullShare * truth.txCap[a]) out.push({ zone: a, source: 'case', value: tx, sigma: SENSORS.case.rel });
  });
  return out;
}
