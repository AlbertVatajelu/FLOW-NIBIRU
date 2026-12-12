// Prognozele pe zone (08d §3; 06 §9): liniară, atracția pe zone, prognoza pe program, banda „Următoarea oră”.
import { AREAS, COMMERCE, DAY, PERSONAS, STEPS, VENUES, venueWeight, type SimEventDef } from './world';

export const ALERT_HORIZON = 3; // alerta se uită 15 minute înainte
export const HORIZONS = [3, 6, 12]; // raportul: 15, 30, 60 de minute
export const TAU = 8; // pași: tendința se stinge în ~40 de minute
export const LEARN = 0.2; // rata de învățare a factorului c
export const FULL = 1.1; // în model, zona e „plină” la 110%

// h pași înainte, din valoarea de acum și cea de acum doi pași.
export const linear = (now: number, before2: number, h: number) => Math.max(0, now + ((now - before2) / 2) * h);

// Ce parte din atracția stațiunii are fiecare zonă la minutul m (suma = 1).
export function attraction(events: SimEventDef[], mix: number[], m: number): number[] {
  const mixSum = mix.reduce((t, w) => t + w, 0);
  const out = new Array<number>(AREAS.length).fill(0);
  for (const v of VENUES) {
    // La o scenă: ponderea biletelor primului eveniment cu bilet al locului (se știe câte s-au vândut, nu cine le are).
    const ticketed = v.cat === 'scena' ? events.find((e) => e.venue === v.name && e.ticketShare != null) : undefined;
    const tickets = ticketed ? ticketed.ticketShare! : 1;
    const [lo, hi] = COMMERCE[v.cat].stay;
    let c = 0;
    PERSONAS.forEach((p, k) => (c += (mix[k] / mixSum) * venueWeight(p, v, events, m) * tickets * ((lo + hi) / 2)));
    out[v.area] += c;
  }
  const total = out.reduce((t, x) => t + x, 0);
  return out.map((x) => x / total);
}

// Prognoza pe program: atracția pentru fiecare pas al zilei plus 12; factorul c al fiecărei zone se învață pas cu pas.
export function scheduleForecast(events: SimEventDef[], mix: number[]) {
  const attr = Array.from({ length: STEPS + 12 }, (_, t) => attraction(events, mix, DAY.start + t * DAY.step));
  const c = new Array<number>(AREAS.length).fill(1);
  return {
    attr,
    c,
    // Învățarea la pasul t, din totalul exact și din ce vede FLOW.
    learn(t: number, total: number, seen: ArrayLike<number>) {
      for (let z = 0; z < AREAS.length; z++) {
        const g = total * attr[t][z];
        if (g > 50 && seen[z] > 50) c[z] += LEARN * (seen[z] / g - c[z]);
      }
    },
    // Prognoza zonei z, h pași după t, limitată la [0, 110% din capacitate].
    at(t: number, z: number, now: number, before2: number, total: number, h: number) {
      const f = 1 - Math.exp(-h / TAU);
      const p = now + ((now - before2) / 2) * TAU * f + c[z] * total * (attr[t + h][z] - attr[t][z]) * f;
      return Math.min(Math.max(p, 0), FULL * AREAS[z].cap);
    },
  };
}

// Banda „Următoarea oră”: pentru fiecare pas t (după învățare), zonele încă sub prag care, după prognoza pe program,
// îl ating la un h între 1 și 12; pentru fiecare zonă primul h; sortate după h.
export function nextHourBand(
  seen: number[][],
  totals: number[],
  events: SimEventDef[],
  mix: number[],
  limitPct = 85,
): { zone: number; h: number }[][] {
  const fc = scheduleForecast(events, mix);
  return seen.map((now, t) => {
    fc.learn(t, totals[t], now);
    const before2 = t >= 2 ? seen[t - 2] : null;
    const band: { zone: number; h: number }[] = [];
    for (let z = 0; z < AREAS.length; z++) {
      const lim = (AREAS[z].cap * limitPct) / 100;
      if (now[z] >= lim) continue;
      for (let h = 1; h <= 12; h++) {
        if (fc.at(t, z, now[z], before2 ? before2[z] : 0, totals[t], h) >= lim) {
          band.push({ zone: z, h });
          break;
        }
      }
    }
    return band.sort((a, b) => a.h - b.h);
  });
}
