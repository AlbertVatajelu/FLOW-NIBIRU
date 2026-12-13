/**
 * Bucla unică de randare. O singură instanță per FlowVision; `start` e idempotent (T11: derularea timeline-ului
 * nu creează bucle noi). Se oprește când pagina e ascunsă și se reia când devine vizibilă.
 */
export type FrameFn = (dt: number, time: number) => void;

export interface RafLike { request(cb: (t: number) => void): number; cancel(id: number): void }
const browserRaf: RafLike = { request: (cb) => requestAnimationFrame(cb), cancel: (id) => cancelAnimationFrame(id) };

export class RenderLoop {
  private id: number | null = null;
  private last = 0;
  private elapsed = 0;
  /** numărul de bucle active (trebuie să fie 0 sau 1) */
  static active = 0;
  constructor(private frame: FrameFn, private raf: RafLike = browserRaf) {}
  get running() { return this.id !== null; }
  start() {
    if (this.id !== null) return;
    RenderLoop.active++;
    this.last = 0;
    const tick = (t: number) => {
      if (this.id === null) return;
      // dt plafonat (0,1 s) și nenegativ: după fundal / un cadru întârziat timpul nu „explodează”; la (re)pornire 1/60 s
      const dt = this.last ? Math.min(0.1, Math.max(0, (t - this.last) / 1000)) : 1 / 60;
      this.last = t; this.elapsed += dt;
      this.id = this.raf.request(tick);
      this.frame(dt, this.elapsed);
    };
    this.id = this.raf.request(tick);
  }
  stop() {
    if (this.id === null) return;
    this.raf.cancel(this.id);
    this.id = null;
    RenderLoop.active--;
  }
}
