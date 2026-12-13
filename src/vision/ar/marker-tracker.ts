/**
 * Urmărirea planșei: micșorează cadrul camerei, îl trimite worker-ului de detecție, apoi calculează poziția camerei
 * față de planșă din toate colțurile markerelor văzute (1–4 markere = 4–16 puncte).
 *
 * Totul se calculează în pixelii imaginii procesate; intrinsecii se estimează din câmpul vizual (pe latura lungă),
 * reglabil în setările AR. Poziția e respinsă dacă eroarea de reproiecție e mare sau geometria e implauzibilă.
 */
import { BOARD, MARKER_IDS, markerCornersMm } from './marker-board';
import { MarkerDetector, type DetectedMarker } from './detector';
import { solvePlanarPose, type Intrinsics, type Pose, type V2 } from './pose';

export interface TrackResult {
  pose: Pose | null;
  /** ID-urile markerelor văzute în cadru */
  seen: number[];
  /** eroarea de reproiecție (px în imaginea procesată) */
  rms: number;
  /** durata detecției (ms) */
  ms: number;
  /** momentul cadrului (performance.now) */
  at: number;
  /** intrinsecii în pixelii imaginii procesate și dimensiunea ei */
  K: Intrinsics; w: number; h: number;
  reason?: string;
}

export const MAX_RMS_PX = 2.5;

export function intrinsicsFor(w: number, h: number, fovLongDeg: number): Intrinsics {
  const f = Math.max(w, h) / 2 / Math.tan(((fovLongDeg * Math.PI) / 180) / 2);
  return { fx: f, fy: f, cx: w / 2, cy: h / 2 };
}

/** corespondențe planșă (mm) ↔ imagine (px) din markerele detectate */
export function correspondences(markers: DetectedMarker[]): { obj: V2[]; img: V2[]; ids: number[] } {
  const obj: V2[] = [], img: V2[] = [], ids: number[] = [];
  for (const m of markers) {
    const c = markerCornersMm(m.id);
    if (!c || m.corners.length !== 4) continue;
    ids.push(m.id);
    for (let k = 0; k < 4; k++) { obj.push(c[k]); img.push(m.corners[k]); }
  }
  return { obj, img, ids };
}

/** poziția din markere + verificări de plauzibilitate (folosit și în teste) */
export function estimateBoardPose(markers: DetectedMarker[], K: Intrinsics, prev: Pose | null): { pose: Pose | null; rms: number; seen: number[]; reason?: string } {
  const { obj, img, ids } = correspondences(markers);
  if (!ids.length) return { pose: null, rms: 0, seen: [], reason: 'niciun marker' };
  const sol = solvePlanarPose(K, obj, img, prev);
  if (!sol) return { pose: null, rms: 0, seen: ids, reason: 'poziție nerezolvată' };
  const { pose, rms } = sol;
  if (rms > MAX_RMS_PX) return { pose: null, rms, seen: ids, reason: `eroare mare (${rms.toFixed(1)} px)` };
  const dist = Math.hypot(...pose.t);
  if (dist < 60 || dist > 4000) return { pose: null, rms, seen: ids, reason: 'distanță implauzibilă' };
  // fața tipărită trebuie să privească spre cameră: normala (−z în planșă) are componentă spre cameră
  const n = [-pose.R[2], -pose.R[5], -pose.R[8]];
  if (n[0] * pose.t[0] + n[1] * pose.t[1] + n[2] * pose.t[2] > 0) return { pose: null, rms, seen: ids, reason: 'planșa văzută din spate' };
  return { pose, rms, seen: ids };
}

export class MarkerTracker {
  /** lățimea imaginii procesate (calitatea urmăririi) */
  processWidth = 640;
  /** câmpul vizual al camerei pe latura lungă (grade) */
  fovDeg = 64;
  onResult: ((r: TrackResult) => void) | null = null;
  readonly usingWorker: boolean;
  private worker: Worker | null = null;
  private fallback: MarkerDetector | null = null;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private busy = false;
  private seq = 0;
  private spare: ArrayBuffer | null = null;
  private pending: { seq: number; at: number; w: number; h: number } | null = null;
  private prevPose: Pose | null = null;
  private times: number[] = [];
  lastError: string | null = null;

  constructor() {
    let ok = false;
    try {
      this.worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.onMessage(e.data);
      this.worker.onerror = (e) => { this.lastError = `worker: ${e.message}`; this.useFallback(); };
      this.worker.postMessage({ type: 'init', dictionary: BOARD.dictionary, ids: [...MARKER_IDS] });
      ok = true;
    } catch (e) {
      this.lastError = `worker indisponibil: ${(e as Error).message}`;
    }
    this.usingWorker = ok;
    if (!ok) this.useFallback();
  }

  private useFallback() {
    this.worker?.terminate(); this.worker = null; this.busy = false;
    this.fallback ??= new MarkerDetector(BOARD.dictionary, MARKER_IDS);
  }

  /** frecvența detecției (cadre analizate pe secundă, ultimele 2 s) */
  get detectFps() { const now = performance.now(); this.times = this.times.filter((t) => now - t < 2000); return this.times.length / 2; }

  resetContinuity() { this.prevPose = null; }

  /** trimite cadrul curent la detecție (dacă detectorul e liber) */
  submit(source: CanvasImageSource, srcW: number, srcH: number) {
    if (this.busy || !srcW || !srcH) return;
    const w = Math.min(this.processWidth, srcW), h = Math.round((srcH / srcW) * w);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.spare = null; }
    this.ctx.drawImage(source, 0, 0, w, h);
    const img = this.ctx.getImageData(0, 0, w, h);
    const at = performance.now();
    const seq = ++this.seq;
    if (this.worker) {
      this.busy = true;
      let buf = this.spare && this.spare.byteLength === img.data.byteLength ? this.spare : null;
      if (buf) new Uint8ClampedArray(buf).set(img.data); else buf = img.data.buffer.slice(0);
      this.spare = null;
      this.pending = { seq, at, w, h };
      this.worker.postMessage({ type: 'frame', seq, width: w, height: h, buffer: buf }, [buf]);
    } else if (this.fallback) {
      const t0 = performance.now();
      const markers = this.fallback.detect(w, h, img.data);
      this.finish(markers, performance.now() - t0, at, w, h);
    }
  }

  private onMessage(msg: { type: string; seq?: number; markers?: DetectedMarker[]; ms?: number; error?: string | null; buffer?: ArrayBuffer }) {
    if (msg.type !== 'markers') return;
    this.busy = false;
    if (msg.buffer) this.spare = msg.buffer;
    if (msg.error) this.lastError = msg.error;
    const p = this.pending; this.pending = null;
    if (!p || msg.seq !== p.seq) return;
    this.finish(msg.markers ?? [], msg.ms ?? 0, p.at, p.w, p.h);
  }

  private finish(markers: DetectedMarker[], ms: number, at: number, w: number, h: number) {
    this.times.push(performance.now());
    const K = intrinsicsFor(w, h, this.fovDeg);
    const r = estimateBoardPose(markers, K, this.prevPose);
    if (r.pose) this.prevPose = r.pose;
    this.onResult?.({ pose: r.pose, seen: r.seen, rms: r.rms, ms, at, K, w, h, reason: r.reason });
  }

  dispose() {
    this.worker?.terminate(); this.worker = null;
    this.onResult = null; this.spare = null;
    this.canvas.width = this.canvas.height = 0;
  }
}
