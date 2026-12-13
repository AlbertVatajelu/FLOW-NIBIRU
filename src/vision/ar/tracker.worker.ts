/// <reference lib="webworker" />
/**
 * Worker-ul de detecție: primește cadre RGBA micșorate (transfer, fără copiere), întoarce markerele găsite și
 * restituie bufferul pentru refolosire. Imaginile nu se păstrează și nu pleacă nicăieri în afara acestui worker.
 */
import { MarkerDetector } from './detector';

type In =
  | { type: 'init'; dictionary: string; ids: number[] }
  | { type: 'frame'; seq: number; width: number; height: number; buffer: ArrayBuffer };

let detector: MarkerDetector | null = null;

self.onmessage = (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'init') { detector = new MarkerDetector(msg.dictionary, msg.ids); (self as DedicatedWorkerGlobalScope).postMessage({ type: 'ready' }); return; }
  if (msg.type === 'frame') {
    const t0 = performance.now();
    let markers: ReturnType<MarkerDetector['detect']> = [];
    let error: string | null = null;
    try { if (detector) markers = detector.detect(msg.width, msg.height, new Uint8ClampedArray(msg.buffer)); }
    catch (err) { error = String((err as Error)?.message ?? err); }
    (self as DedicatedWorkerGlobalScope).postMessage({ type: 'markers', seq: msg.seq, markers, ms: performance.now() - t0, error, buffer: msg.buffer }, [msg.buffer]);
  }
};
