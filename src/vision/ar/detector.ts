/**
 * Detecția markerelor ArUco pe un cadru RGBA (js-aruco2, local, fără rețea). Folosită în worker și, dacă worker-ul
 * nu poate porni, direct pe firul principal. Întoarce doar markerele planșei FLOW (celelalte ID-uri sunt ignorate).
 */
import { AR } from '../vendor/js-aruco2.js';

export interface DetectedMarker { id: number; corners: [number, number][] }

export class MarkerDetector {
  private det: InstanceType<typeof AR.Detector>;
  constructor(dictionaryName: string, private allowed: readonly number[], maxHamming = 2) {
    // toleranță mică la biți greșiți: mai puține detecții false pe texturi de pe masă
    this.det = new AR.Detector({ dictionaryName, maxHammingDistance: maxHamming });
  }
  detect(width: number, height: number, data: Uint8ClampedArray): DetectedMarker[] {
    const found = this.det.detect({ width, height, data });
    const out: DetectedMarker[] = [];
    const seen = new Set<number>();
    for (const m of found) {
      if (!this.allowed.includes(m.id) || seen.has(m.id)) continue;
      seen.add(m.id);
      // js-aruco2 dă indici de pixel (centrul pixelului = i); poziția folosește coordonate continue (centrul = i + 0,5).
      // Fără corecție, ancora se deplasează sistematic cu ½ pixel procesat (măsurat în tests/ar.test.ts).
      out.push({ id: m.id, corners: m.corners.map((c) => [c.x + 0.5, c.y + 0.5] as [number, number]) });
    }
    return out;
  }
}
