/**
 * Timpul mișcării conduse de simulare (Timeline.motionTime) — Timeline + Store reale, dt simulat.
 * motionTime = (pas + fază) × MOTION_SECONDS_PER_STEP; ceasul cadrelor (camera, decorul) e separat.
 */
import { describe, expect, it } from 'vitest';
import { Store, initialState } from '../core/state';
import { MAX_TICK_DT, MOTION_SECONDS_PER_STEP, Timeline, motionTimeOf } from '../core/timeline';
import { RenderLoop, type RafLike } from '../core/loop';

const STEPS = 132; // ca replay-ul (16:00 → 02:55)
const K = MOTION_SECONDS_PER_STEP;

function make(over: Parameters<typeof initialState>[0] = {}) {
  const store = new Store(initialState({ step: 10, ...over }));
  const tl = new Timeline(store, STEPS);
  return { store, tl };
}

/** rulează `seconds` secunde reale cu cadre de `dt` (ultimul cadru scurtat ca suma să fie exactă) */
function run(tl: Timeline, seconds: number, dt: number | (() => number)) {
  let left = seconds;
  while (left > 1e-12) {
    const d = Math.min(left, typeof dt === 'function' ? dt() : dt);
    tl.tick(d); left -= d;
  }
}

/** rAF fals: cadrele se dau manual, cu timestampul ales */
class FakeRaf implements RafLike {
  cbs = new Map<number, (t: number) => void>();
  id = 0;
  request(cb: (t: number) => void) { this.cbs.set(++this.id, cb); return this.id; }
  cancel(id: number) { this.cbs.delete(id); }
  fire(t: number) { const all = [...this.cbs.values()]; this.cbs.clear(); for (const cb of all) cb(t); }
}

describe('conversia pas → timp de mișcare', () => {
  it('e explicită: 0,5 s de mișcare pe pas; la 2 pași/s = 1 s de mișcare pe secundă reală (calibrarea veche)', () => {
    expect(K).toBe(0.5);
    expect(motionTimeOf(0, 0)).toBe(0);
    expect(motionTimeOf(67, 0.5)).toBeCloseTo(33.75, 12);
    const { store, tl } = make();
    expect(store.state.speed).toBe(2);
    tl.play();
    const t0 = tl.motionTime;
    run(tl, 1, 1 / 60);
    expect(tl.motionTime - t0).toBeCloseTo(1, 9);
  });
  it('e mărginit (≤ 66 s pe tot replay-ul): fără pierdere de precizie în shader', () => {
    expect(motionTimeOf(STEPS - 1, 0.999)).toBeLessThan(66);
  });
});

describe('pauză, cameră, reluare', () => {
  it('pauza îngheață mișcarea: faza rămâne, timpul nu mai avansează', () => {
    const { tl } = make();
    tl.play(); run(tl, 0.37, 1 / 60);
    const frozen = tl.motionTime, ph = tl.phase;
    expect(ph).toBeGreaterThan(0);
    tl.pause();
    expect(tl.motionTime).toBe(frozen);
    expect(tl.phase).toBe(ph);
  });
  it('camera se mișcă pe pauză (cadrele continuă): particulele rămân pe loc', () => {
    const { tl } = make();
    tl.play(); run(tl, 0.4, 1 / 60); tl.pause();
    const frozen = tl.motionTime;
    let frameClock = 0;
    for (let i = 0; i < 600; i++) { const changed = tl.tick(1 / 60); frameClock += 1 / 60; expect(changed).toBe(false); }
    expect(frameClock).toBeGreaterThan(9.9); // ceasul cadrelor (camera, decorul) a mers 10 s
    expect(tl.motionTime).toBe(frozen); // mișcarea nu
  });
  it('reluarea continuă fără salt (primul cadru adaugă exact dt × viteză × 0,5 s)', () => {
    const { tl } = make();
    tl.play(); run(tl, 0.63, 1 / 60); tl.pause();
    const frozen = tl.motionTime;
    tl.play();
    expect(tl.motionTime).toBe(frozen);
    tl.tick(1 / 60);
    expect(tl.motionTime - frozen).toBeCloseTo((1 / 60) * 2 * K, 12);
  });
  it('cu redarea oprită desenul ocupării coincide cu pasul afișat (faza e doar pentru mișcare)', () => {
    const { tl } = make();
    tl.play(); run(tl, 0.3, 1 / 60);
    expect(tl.visualStep).toBeCloseTo(10 + tl.phase, 12);
    tl.pause();
    expect(tl.phase).toBeGreaterThan(0);
    expect(tl.visualStep).toBe(10);
  });
  it('la trecerea de pas mișcarea e continuă (fără salt la schimbarea pasului)', () => {
    const { store, tl } = make();
    tl.play();
    let prev = tl.motionTime, maxJump = 0, steps = 0;
    for (let i = 0; i < 305; i++) { // 5,08 s → 10 pași (departe de pragul exact)
      if (tl.tick(1 / 60)) steps++;
      maxJump = Math.max(maxJump, Math.abs(tl.motionTime - prev - (1 / 60) * store.state.speed * K));
      prev = tl.motionTime;
    }
    expect(steps).toBe(10);
    expect(maxJump).toBeLessThan(1e-9);
  });
});

describe('derulare, repornire', () => {
  it('derularea (setStep): faza particulelor urmează timpul ales, determinist', () => {
    const { tl } = make();
    tl.play(); run(tl, 1.234, 1 / 60);
    tl.setStep(40);
    expect(tl.phase).toBe(0);
    expect(tl.motionTime).toBe(40 * K);
    tl.setStep(99.6); // trasul cu degetul dă valori fracționare: se rotunjește la pasul întreg
    expect(tl.motionTime).toBe(100 * K);
  });
  it('next / prev / semn de carte: timp determinat doar de pas', () => {
    const { tl } = make();
    tl.play(); run(tl, 0.41, 1 / 60);
    tl.next();
    expect(tl.motionTime).toBe(tl.step * K);
    tl.prev();
    expect(tl.motionTime).toBe(tl.step * K);
  });
  it('repornirea dă aceeași stare vizuală inițială, indiferent de istoric', () => {
    const a = make(), b = make({ step: 90, speed: 8 });
    a.tl.play(); run(a.tl, 2.7, 1 / 30); a.tl.pause();
    b.tl.play(); run(b.tl, 0.9, 1 / 144);
    for (const x of [a, b]) { x.tl.pause(); x.tl.restart(); }
    expect(a.tl.motionTime).toBe(0); expect(b.tl.motionTime).toBe(0);
    expect(a.tl.visualStep).toBe(b.tl.visualStep);
    // după aceeași redare, aceeași stare
    a.store.set({ speed: 2 }); b.store.set({ speed: 2 });
    a.tl.play(); b.tl.play();
    run(a.tl, 1.6, 1 / 60); run(b.tl, 1.6, 1 / 120);
    expect(a.tl.step).toBe(b.tl.step);
    expect(a.tl.motionTime).toBeCloseTo(b.tl.motionTime, 9);
  });
  it('la capăt redarea se oprește determinist (faza 0, ultimul pas), iar play repornește de la 0', () => {
    for (const fps of [30, 60, 120]) {
      const { store, tl } = make({ step: STEPS - 3 });
      tl.play(); run(tl, 5, 1 / fps);
      expect(store.state.playing).toBe(false);
      expect(tl.step).toBe(STEPS - 1);
      expect(tl.motionTime).toBe((STEPS - 1) * K);
      tl.play();
      expect(tl.step).toBe(0); expect(tl.motionTime).toBe(0);
    }
  });
});

describe('viteza și rata de cadre', () => {
  it('mișcarea urmează rata: 1/2/4/8 pași/s → 0,5/1/2/4 s de mișcare pe secundă reală', () => {
    for (const speed of [1, 2, 4, 8]) {
      const { tl } = make({ speed, step: 0 });
      tl.play(); run(tl, 2, 1 / 60);
      expect(tl.motionTime).toBeCloseTo(2 * speed * K, 9);
    }
  });
  it('schimbarea vitezei în timpul redării: fără salt, rata nouă de la cadrul următor', () => {
    const { store, tl } = make({ step: 0 });
    tl.play(); run(tl, 1, 1 / 60);
    const t1 = tl.motionTime;
    store.set({ speed: 8 });
    expect(tl.motionTime).toBe(t1);
    run(tl, 1, 1 / 60);
    expect(tl.motionTime - t1).toBeCloseTo(8 * K, 9);
  });
  it('30, 60, 120 fps și dt variabil dau același pas și același timp de mișcare', () => {
    const results = [1 / 30, 1 / 60, 1 / 120].map((dt) => { const { tl } = make(); tl.play(); run(tl, 3.3, dt); return tl; });
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const v = make(); v.tl.play(); run(v.tl, 3.3, () => 0.004 + 0.06 * rnd()); // 16–250 fps amestecat
    for (const tl of [...results, v.tl]) {
      expect(tl.step).toBe(results[0].step);
      expect(tl.motionTime).toBeCloseTo(10 * K + 3.3 * 2 * K, 9);
    }
  });
});

describe('fundal, bucla unică, schimbarea modului', () => {
  it('un tick uriaș (revenire din fundal, sesiune XR suspendată) e plafonat la MAX_TICK_DT', () => {
    const { tl } = make();
    tl.play();
    const t0 = tl.motionTime;
    tl.tick(42); // 42 s „acumulate”
    expect(tl.motionTime - t0).toBeCloseTo(MAX_TICK_DT * 2 * K, 12);
    tl.tick(Number.NaN); tl.tick(-1); tl.tick(Infinity);
    expect(Number.isFinite(tl.motionTime)).toBe(true);
  });
  it('RenderLoop: dt plafonat la 0,1 s, nenegativ, 1/60 la repornire după fundal', () => {
    const raf = new FakeRaf();
    const dts: number[] = [];
    const loop = new RenderLoop((dt) => dts.push(dt), raf);
    loop.start();
    raf.fire(1000); raf.fire(1016.7); raf.fire(31016.7); // 30 s fără cadre (fila în fundal, fără visibilitychange)
    raf.fire(31000); // timestamp înapoi (ceas ciudat)
    expect(dts[0]).toBeCloseTo(1 / 60, 9);
    expect(dts[1]).toBeCloseTo(0.0167, 9);
    expect(dts[2]).toBe(0.1);
    expect(dts[3]).toBe(0);
    loop.stop(); // document.hidden
    raf.fire(90000); // niciun cadru cât e oprită
    expect(dts.length).toBe(4);
    loop.start(); raf.fire(120000); // revenire după 89 s
    expect(dts[4]).toBeCloseTo(1 / 60, 9);
    loop.stop();
  });
  it('o singură buclă avansează timeline-ul: start idempotent; în WebXR bucla proprie e oprită și cadrele vin din sesiune', () => {
    const { store, tl } = make({ step: 0 });
    const raf = new FakeRaf();
    let frameClock = 0;
    const frame = (dt: number) => { frameClock += dt; tl.tick(dt); };
    const loop = new RenderLoop(frame, raf);
    const before = RenderLoop.active;
    loop.start(); loop.start(); loop.start();
    expect(RenderLoop.active - before).toBe(1);
    tl.play();
    let t = 0;
    for (let i = 0; i < 60; i++) raf.fire((t += 1000 / 60)); // 1 s: 3D
    store.set({ mode: 'map' }); // Hartă: același timp, nicio resetare
    for (let i = 0; i < 60; i++) raf.fire((t += 1000 / 60));
    const atXr = tl.motionTime;
    // WebXR: FlowVision.setExternalLoop(true) oprește bucla; xrFrame(dt) apelează frame(dt)
    loop.stop();
    expect(RenderLoop.active - before).toBe(0);
    store.set({ mode: 'ar' });
    expect(tl.motionTime).toBe(atXr);
    raf.fire((t += 1000 / 60)); // bucla oprită nu mai avansează nimic
    expect(tl.motionTime).toBe(atXr);
    for (let i = 0; i < 72; i++) frame(1 / 72); // 1 s la 72 Hz din sesiunea XR
    loop.start(); store.set({ mode: '3d' }); // ieșire din XR
    for (let i = 0; i < 60; i++) raf.fire((t += 1000 / 60));
    loop.stop();
    // 4 s de redare în total (primul cadru după fiecare pornire = 1/60 s): fără accelerare, fără resetare
    expect(frameClock).toBeCloseTo(4, 6);
    expect(tl.motionTime).toBeCloseTo(frameClock * 2 * K, 6);
  });
  it('schimbarea modului, a variantei și comparația A/B nu ating faza sau pasul (același timp pentru ambele jumătăți)', () => {
    const { store, tl } = make();
    tl.play(); run(tl, 0.77, 1 / 60);
    const m = tl.motionTime, ph = tl.phase;
    store.set({ mode: 'map' }); store.set({ mode: 'ar' }); store.set({ mode: '3d' });
    store.set({ variant: 'A' }); store.set({ compare: 'split' }); store.set({ compare: 'diff' });
    expect(tl.phase).toBe(ph);
    expect(tl.motionTime).toBe(m); // FlowVision dă același crowdTime ambelor mulțimi din ecranul împărțit
  });
});

describe('urmărire (held)', () => {
  it('faza avansează, pasul nu trece singur; mișcarea se oprește la 0,999 până vine pasul laptopului', () => {
    const { tl } = make();
    tl.held = true; tl.play();
    run(tl, 3, 1 / 60);
    expect(tl.step).toBe(10);
    expect(tl.phase).toBe(0.999);
    expect(tl.motionTime).toBeCloseTo((10 + 0.999) * K, 12);
  });
  it('la ultimul pas urmăritorul nu oprește singur redarea (o decide laptopul)', () => {
    const { store, tl } = make({ step: STEPS - 1 });
    tl.held = true; store.set({ playing: true });
    tl.tick(1 / 60);
    expect(store.state.playing).toBe(true);
    expect(tl.phase).toBe(0);
  });
});
