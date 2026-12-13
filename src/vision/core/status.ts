import type { StatusLevel } from './types';

/** Pragurile din brief §10 și din manifestul replay (densityStatus.thresholds): 60 și 85. */
export const THRESHOLDS = { busy: 60, crowded: 85 } as const;

export function occupancyPct(occupancy: number, capacityPersons: number): number {
  return (100 * occupancy) / capacityPersons;
}

/** < 60 Liber; 60 ≤ p < 85 Aglomerat; ≥ 85 Foarte aglomerat (egalitatea trece în treapta de sus). */
export function statusLevel(pct: number): StatusLevel {
  return pct >= THRESHOLDS.crowded ? 2 : pct >= THRESHOLDS.busy ? 1 : 0;
}

export const STATUS_LABEL = ['Liber', 'Aglomerat', 'Foarte aglomerat'] as const;
/** simbol pentru cine nu distinge culorile: cerc gol, cerc pe jumătate, cerc plin */
export const STATUS_ICON = ['○', '◐', '●'] as const;
export const STATUS_COLOR = ['#74ca3b', '#f5b83d', '#ff6a6a'] as const;

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('ro-RO');
}
export function formatPct(p: number, digits = 1): string {
  return `${p.toLocaleString('ro-RO', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}
export function formatSigned(n: number, digits = 0): string {
  const s = Math.abs(n).toLocaleString('ro-RO', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}
