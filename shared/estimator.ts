// Estimatorul (08d §2; 06 §10): câți oameni sunt în fiecare zonă, din totalul exact de la porți și senzorii simulați.
// Pe zonă: un filtru Kalman pe o variabilă; suma pe zone e adusă la totalul de la porți.
import { SENSORS, SOURCE_IDS, type Obs, type SourceId } from './sensors';

export const Q_REL = 0.2; // cât se poate schimba o zonă într-un pas, relativ, la minimum 100 de oameni
export const RATE_ALPHA = 0.2;
export const Z95 = 1.96;

export interface ZoneEstimate {
  estimate: number;
  low: number;
  high: number;
  sources: SourceId[]; // „porti” prima
  ageSec: number; // cea mai veche sursă folosită
}

export function createEstimator(zones: number) {
  const x = new Array<number>(zones).fill(0);
  const P = new Array<number>(zones).fill(1e12); // „nu știm nimic”
  const rate = new Array<number>(zones).fill(0); // tranzacții pe om și pas; 0 = necalibrată

  return {
    step(total: number, obs: Obs[]): ZoneEstimate[] {
      // 1. Conversia în oameni; o valoare care nu iese număr finit se ignoră.
      const sum = (src: SourceId) => obs.reduce((t, o) => (o.source === src ? t + o.value : t), 0);
      const wifiSum = sum('wifi');
      const appSum = sum('aplicatie');
      const byZone: { source: SourceId; value: number; sigma: number }[][] = Array.from({ length: zones }, () => []);
      for (const o of obs) {
        const v =
          o.source === 'wifi'
            ? (o.value * total) / wifiSum
            : o.source === 'aplicatie'
              ? (o.value * total) / appSum
              : o.source === 'case'
                ? o.value / rate[o.zone]
                : o.value;
        if (Number.isFinite(v)) byZone[o.zone].push({ source: o.source, value: v, sigma: o.sigma });
      }

      for (let z = 0; z < zones; z++) {
        // 2. Predicția.
        P[z] += (Q_REL * Math.max(x[z], 100)) ** 2;
        const m = byZone[z];
        if (!m.length) continue; // fără măsurători rămâne cu predicția
        // 3. Combinarea surselor zonei.
        const exact = m.filter((o) => o.sigma === 0);
        let zv: number;
        let R: number;
        if (exact.length) {
          zv = exact.reduce((t, o) => t + o.value, 0) / exact.length;
          R = 0;
        } else {
          let wsum = 0;
          let vw = 0;
          let plain = 0;
          for (const o of m) {
            const w = 1 / o.sigma ** 2;
            wsum += w;
            vw += o.value * w;
            plain += o.value;
          }
          zv = vw / wsum;
          R = (plain / m.length) ** 2 / wsum;
        }
        // 4. Filtrul Kalman.
        const K = R === 0 ? 1 : P[z] / (P[z] + R);
        x[z] += K * (zv - x[z]);
        P[z] *= 1 - K;
      }

      // 5. Suma pe zone = totalul de la porți.
      const S = P.reduce((t, p) => t + p, 0);
      const open = P.map((p) => p > 0);
      for (;;) {
        const rest = total - x.reduce((t, v) => t + v, 0);
        let sp = 0;
        for (let z = 0; z < zones; z++) if (open[z]) sp += P[z];
        if (sp === 0) break;
        let closed = false;
        for (let z = 0; z < zones; z++) {
          if (!open[z]) continue;
          x[z] += (P[z] / sp) * rest;
          if (x[z] < 0) {
            x[z] = 0;
            open[z] = false;
            closed = true;
          }
        }
        if (!closed) break;
      }
      if (S > 0) for (let z = 0; z < zones; z++) P[z] -= P[z] ** 2 / S;

      // 6. Rata caselor.
      for (const o of obs) {
        if (o.source !== 'case' || !(x[o.zone] > 0)) continue;
        const r = o.value / x[o.zone];
        rate[o.zone] = rate[o.zone] === 0 ? r : rate[o.zone] + RATE_ALPHA * (r - rate[o.zone]);
      }

      // 7. Ieșirea pe zonă.
      return x.map((est, z) => {
        const half = Z95 * Math.sqrt(P[z]);
        const sources: SourceId[] = ['porti'];
        for (const o of byZone[z]) if (!sources.includes(o.source)) sources.push(o.source);
        return {
          estimate: est,
          low: Math.max(0, est - half),
          high: est + half,
          sources,
          ageSec: Math.max(...sources.map((s) => SENSORS[s].ageSec)),
        };
      });
    },
  };
}

// Sursele ca biți, în ordinea SOURCE_IDS (pentru seria estimărilor din rezultatul zilei).
export const sourceBits = (sources: SourceId[]) => sources.reduce((b, s) => b | (1 << SOURCE_IDS.indexOf(s)), 0);
