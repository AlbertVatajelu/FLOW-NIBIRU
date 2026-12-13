import type { Quality } from '../core/types';

export interface QualityPreset {
  name: Exclude<Quality, 'auto'>;
  maxPixelRatio: number;
  msaa: number;
  bloom: boolean;
  shadows: boolean;
  shadowMapSize: number;
  /** câte persoane reprezintă o particulă (raport documentat în legendă) */
  personsPerParticle: number;
  beams: boolean;
}

export const PRESETS: Record<Exclude<Quality, 'auto'>, QualityPreset> = {
  low: { name: 'low', maxPixelRatio: 1, msaa: 0, bloom: false, shadows: false, shadowMapSize: 0, personsPerParticle: 40, beams: false },
  medium: { name: 'medium', maxPixelRatio: 1.5, msaa: 4, bloom: true, shadows: false, shadowMapSize: 0, personsPerParticle: 20, beams: true },
  high: { name: 'high', maxPixelRatio: 2, msaa: 4, bloom: true, shadows: true, shadowMapSize: 2048, personsPerParticle: 10, beams: true },
};

export function isProbablyMobile(): boolean {
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
}

/** AUTO: pornește de la un preset după dispozitiv; scena coboară o treaptă dacă FPS-ul măsurat rămâne sub 30. */
export function resolveQuality(q: Quality): QualityPreset {
  if (q !== 'auto') return PRESETS[q];
  return isProbablyMobile() ? PRESETS.medium : PRESETS.high;
}

export const QUALITY_LABEL: Record<Quality, string> = { low: 'Scăzută', medium: 'Medie', high: 'Ridicată', auto: 'Automată' };
