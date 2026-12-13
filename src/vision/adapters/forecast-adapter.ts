/**
 * ForecastDataProvider: interfața pentru prognoze VALIDATE (orizonturi +15 / +30 / +60 min).
 * Regula (brief §16): ocuparea viitoare din replay NU se afișează niciodată ca prognoză; stratul de prognoză
 * se activează doar pentru orizonturile pentru care un furnizor dă valori produse de un model.
 * Rendering-ul nu calculează prognoze.
 */
import type { Variant } from '../core/types';

export type Horizon = 15 | 30 | 60;
export interface ForecastValue { zoneId: string; mean: number; low?: number; high?: number }

export interface ForecastDataProvider {
  readonly kind: 'forecast';
  readonly available: boolean;
  /** motivul, în română, când nu e disponibil */
  readonly reason: string;
  horizons(): Horizon[];
  forecast(variant: Variant, seed: number, step: number, horizon: Horizon): ForecastValue[] | null;
}

/**
 * Starea actuală: exporturile R-202 găsite în laborator (results/experiments/EXP-202-OBSERVE-2/sensor-series.csv)
 * sunt pe semințele 2032–2036, doar varianta B, cu amprenta de motor 5c5e97ef9d2e; replay-ul flow-replay-v1
 * are semințele 2027–2031 și amprenta 1335c87c6327. Nu sunt compatibile, deci prognoza rămâne indisponibilă.
 */
export class UnavailableForecastProvider implements ForecastDataProvider {
  readonly kind = 'forecast' as const;
  readonly available = false;
  constructor(readonly reason = 'Prognoză indisponibilă: nu există încă exporturi de prognoză compatibile cu acest replay (R-202 e pe alte seed-uri și altă versiune a motorului).') {}
  horizons(): Horizon[] { return []; }
  forecast(): null { return null; }
}
