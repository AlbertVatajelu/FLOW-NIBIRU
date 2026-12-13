import type { Store } from './state';

/** Ora afișată a unui pas: pasul 0 = 16:00, pasul 131 = 02:55 a doua zi. Aceeași formulă ca loaderul replay. */
export function stepClock(step: number, startMinute = 960, stepMinutes = 5) {
  const minuteOfDay = startMinute + stepMinutes * step;
  const dayOffset = Math.floor(minuteOfDay / 1440);
  const mm = minuteOfDay % 1440;
  const clock = `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
  return { step, minuteOfDay, dayOffset, afterMidnight: dayOffset > 0, clock, label: dayOffset > 0 ? `${clock} (+1 zi)` : clock };
}

/**
 * Conversia explicită pas de simulare → timp de mișcare (secunde de animație pe pas).
 * Mișcarea condusă de simulare (oscilația particulelor mulțimii, pulsurile fluxurilor, inelele recomandărilor, în
 * 3D, Hartă, AR și WebXR, pe ambele jumătăți ale ecranului împărțit) folosește UN SINGUR timp:
 *
 *     motionTime = (pas + fază) × MOTION_SECONDS_PER_STEP
 *
 * La viteza implicită (2 pași/s) dă 1 s de mișcare pe secundă reală, adică exact calibrarea de dinainte; la 1, 4 sau
 * 8 pași/s mișcarea urmează rata (0,5 / 2 / 4 s pe secundă). Fiind funcție de pas, pauza o îngheață, derularea o
 * mută la pasul ales, repornirea dă aceeași stare inițială, iar laptopul și telefonul (aceeași pereche pas + fază)
 * desenează particulele în aceleași poziții. E mărginit (≤ 66 s pentru 132 de pași): fără pierdere de precizie float32
 * în shader după ore de rulare. Ceasul cadrelor (camera, decorul, pinii) rămâne separat, în FlowVision.
 */
export const MOTION_SECONDS_PER_STEP = 0.5;
export function motionTimeOf(step: number, phase: number): number { return (step + phase) * MOTION_SECONDS_PER_STEP; }

/**
 * Plafonul unui `tick` (s), același ca în RenderLoop și în bucla WebXR: după fundal, un cadru întârziat sau o pauză a
 * sesiunii XR nu sare pași și nu „explodează” timpul acumulat.
 */
export const MAX_TICK_DT = 0.1;

/**
 * Timeline-ul autoritar. Pasul numeric (întreg) stă în Store; aici se ține doar faza vizuală [0, 1) dintre
 * pasul curent și următorul. Cifrele afișate vin mereu din pasul întreg (vezi docs/TIMELINE.md). Timeline-ul nu are
 * buclă proprie: e avansat de bucla unică de randare prin `tick(dt)` (RenderLoop sau, în WebXR, `FlowVision.xrFrame`).
 */
export class Timeline {
  /**
   * Faza [0, 1) a pasului curent. Avansează doar cât rulează redarea. Pauza o ÎNGHEAȚĂ (nu o mai pune pe 0), ca
   * mișcarea să stea exact pe loc și să continue fără salt la reluare. Revine la 0 la orice schimbare explicită de pas
   * (setStep, next, prev, restart, derulare, semn de carte) și la capătul timeline-ului.
   */
  phase = 0;
  /**
   * Urmărire (telefonul care urmărește laptopul, src/integration/live-sync.ts): cât rulează, faza vizuală avansează
   * lin, dar pasul NU trece singur la următorul (îl dă laptopul), ca telefonul să nu o ia înainte.
   */
  held = false;
  readonly steps: number;
  constructor(private store: Store, steps: number) { this.steps = steps; }
  get step() { return this.store.state.step; }
  /**
   * Valoarea continuă pentru desenul ocupării (pas + fază) cât rulează. Cu redarea oprită desenul coincide exact cu
   * pasul afișat (docs/TIMELINE.md), chiar dacă faza e înghețată pentru mișcare.
   */
  get visualStep() { return this.store.state.playing ? Math.min(this.steps - 1, this.step + this.phase) : this.step; }
  /** timpul autoritar al mișcării conduse de simulare (s); vezi MOTION_SECONDS_PER_STEP */
  get motionTime() { return motionTimeOf(this.step, this.phase); }
  setStep(step: number) {
    const s = Math.max(0, Math.min(this.steps - 1, Math.round(step)));
    this.phase = 0;
    this.store.set({ step: s });
  }
  next() { this.pause(); this.setStep(this.step + 1); }
  prev() { this.pause(); this.setStep(this.step - 1); }
  restart() { this.setStep(0); }
  play() { if (this.step >= this.steps - 1) this.setStep(0); this.store.set({ playing: true }); }
  /** oprește redarea; faza rămâne (mișcarea îngheață pe loc, reluarea continuă de acolo) */
  pause() { this.store.set({ playing: false }); }
  toggle() { if (this.store.state.playing) this.pause(); else this.play(); }
  /**
   * Avansează redarea cu `dt` secunde reale (plafonat la MAX_TICK_DT): faza crește cu dt × viteză (pași/s).
   * La ultimul pas redarea se oprește (cu faza 0, deterministă). Întoarce true dacă s-a schimbat pasul.
   */
  tick(dt: number): boolean {
    const st = this.store.state;
    if (!st.playing || !(dt > 0)) return false;
    const last = this.steps - 1;
    if (this.step >= last) {
      // la capăt: urmăritorul așteaptă decizia laptopului, altfel redarea se oprește aici
      this.phase = 0;
      if (!this.held) this.store.set({ playing: false });
      return false;
    }
    this.phase += Math.min(dt, MAX_TICK_DT) * st.speed;
    if (this.held) { this.phase = Math.min(this.phase, 0.999); return false; }
    let changed = false;
    while (this.phase >= 1) {
      this.phase -= 1;
      this.store.set({ step: this.step + 1 });
      changed = true;
      if (this.step >= last) { this.phase = 0; this.store.set({ playing: false }); break; }
    }
    return changed;
  }
}
