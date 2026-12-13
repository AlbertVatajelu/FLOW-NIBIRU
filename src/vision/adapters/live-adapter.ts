/**
 * FutureLiveDataProvider: DOAR interfața. Nu există încă date reale de integrare.
 * Când aplicația principală va avea un flux live, îl poate implementa fără să schimbe rendering-ul.
 * Datele live trebuie etichetate diferit de replay (nu „REPLAY · DATE SINTETICE”).
 */
export interface LiveZoneSnapshot { zoneId: string; occupancy: number; capacityPersons: number; observedAt: string; source: 'sensors' | 'estimate' }

export interface FutureLiveDataProvider {
  readonly kind: 'live';
  /** eticheta de afișat (ex.: „LIVE · ESTIMARE SENZORI”) */
  readonly label: string;
  subscribe(onSnapshot: (zones: LiveZoneSnapshot[]) => void, onError: (e: Error) => void): () => void;
}
