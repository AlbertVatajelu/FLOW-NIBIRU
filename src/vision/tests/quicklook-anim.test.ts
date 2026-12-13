/**
 * Macheta ANIMATĂ pentru iPhone (toată seara în buclă, src/ar/crowd-plan.ts + src/ar/quicklook.ts), din datele reale
 * (geo.json, ziua NIBIRU cu FLOW din motorul nostru, fluxurile lui). Verifică: numărul de oameni-simbol din fiecare zonă = ținta
 * round(ocupare / P) la FIECARE pas; mutările vin în cea mai mare parte din fluxurile modelului; oamenii sunt în zona
 * lor la pas; pereții au înălțimea și culoarea pasului; fișierul USDZ are animația (timeSamples, endTimeCode) și
 * încape în buget. `QUICKLOOK_SAVE_ANIM=<fișier.usdz>` salvează macheta. Nu înlocuiește un test pe iPhone.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { SEED, nibiru, geo as loadGeo, replay as loadReplay } from './helpers';
import { runOf, toMobility, truthOf } from '../../../shared/vision';
import { AREAS } from '../../../shared/world';
import type { GeoData, MobilityRun, StatusLevel } from '../core/types';
import { snapshot, zoneOrder } from '../core/snapshot';
import { WALL_HEIGHT } from '../map/zones';
import { planCrowd, tokenAt, tokenVisible, niceCeil, MOVE_EDGE, MOVE_JITTER, type CrowdPlan } from '../ar/crowd-plan';
import { BUDGET, SECONDS_PER_STEP, SECONDS_PER_STEP_MAX, SECONDS_PER_STEP_MIN, buildExportScene, buildUSDZFromInput, secondsPerStepForSpeed, type ZoneOccupancy } from '../ar/quicklook';

const near = (p: [number, number], quad: [number, number][], m: number) => {
  const xs = quad.map((q) => q[0]), ys = quad.map((q) => q[1]);
  return p[0] >= Math.min(...xs) - m && p[0] <= Math.max(...xs) + m && p[1] >= Math.min(...ys) - m && p[1] <= Math.max(...ys) + m;
};

describe('AR pe masă (iPhone), varianta animată: seara în buclă', () => {
  const geo: GeoData = loadGeo();
  const b = nibiru()[1];
  const mob: MobilityRun = toMobility(runOf('B', truthOf(b), b), SEED)!; // FLOW: fluxurile motorului nostru
  let steps: ZoneOccupancy[][];
  let plan: CrowdPlan;

  beforeAll(async () => {
    const replay = await loadReplay();
    const order = zoneOrder(replay, geo.zones.map((z) => z.id));
    steps = [];
    for (let s = 0; s < replay.steps; s++) steps.push(snapshot(replay, 'B', SEED, s, order).map((x) => ({ id: x.id, occupancy: x.occupancy, pct: x.pct, level: x.level })));
    plan = planCrowd({
      zones: geo.zones.map((z) => ({ id: z.id, quad: z.quad })), outline: geo.outline.pts, entrances: geo.entrances.map((e) => e.at),
      occ: steps.map((r) => r.map((z) => z.occupancy)), od: mob.odPerStep, odZones: mob.zones, maxTokens: 480, seed: SEED,
    });
  }, 60_000);

  it('valoarea „frumoasă” a unui simbol', () => {
    expect([niceCeil(7), niceCeil(140), niceCeil(162), niceCeil(1000), niceCeil(0)]).toEqual([10, 200, 200, 1000, 1]);
  });

  it('la fiecare pas, simbolurile din fiecare zonă = round(ocupare / P), exact', () => {
    expect(plan.steps).toBe(steps.length);
    for (let s = 0; s < plan.steps; s++) expect(plan.counts[s], `pasul ${s}`).toEqual(plan.targets[s]);
    // pasul 76 (22:20): Central Stage = ocuparea din motor
    const ci = geo.zones.findIndex((z) => z.id === 'center');
    const c76 = b.areaSeries[76][AREAS.findIndex((a) => a.id === 'center')];
    expect(steps[76][ci].occupancy).toBe(c76);
    expect(plan.targets[76][ci]).toBe(Math.round(c76 / plan.personsPerToken));
  });

  it('cele mai multe mutări vin din fluxurile modelului; simbolurile rămân sub limită', () => {
    expect(plan.movesOD).toBeGreaterThan(plan.movesFix);
    expect(plan.tokens.length).toBeLessThanOrEqual(600);
    expect(Math.max(...plan.targets.map((r) => r.reduce((a, b) => a + b, 0)))).toBeLessThanOrEqual(480);
  });

  it('la pas, cei vizibili sunt exact cei din zone și stau în zona lor; timpii sunt strict crescători', () => {
    for (const s of [10, 40, 76, 100, 130]) {
      let visible = 0;
      for (const tr of plan.tokens) {
        for (let k = 1; k < tr.pos.length; k++) expect(tr.pos[k].t).toBeGreaterThan(tr.pos[k - 1].t);
        if (!tokenVisible(tr, s)) continue;
        visible++;
        const p = tokenAt(tr, s);
        expect(geo.zones.some((z) => near(p, z.quad, 6)), `pasul ${s}: ${p}`).toBe(true);
      }
      expect(visible, `pasul ${s}`).toBe(plan.counts[s].reduce((a, b) => a + b, 0));
    }
  });

  it('mersul e lin: fiecare deplasare ține ≥ 75 % din pas și nu trece peste un pas întreg', () => {
    let moves = 0;
    for (const tr of plan.tokens) {
      for (let k = 1; k < tr.pos.length; k++) {
        const a = tr.pos[k - 1], b = tr.pos[k];
        if (a.p[0] === b.p[0] && a.p[1] === b.p[1]) continue; // stă pe loc
        // în afara festivalului (ascuns): de la poarta de ieșire la poarta de intrare următoare, nu se vede
        if (!tokenVisible(tr, (a.t + b.t) / 2)) continue;
        moves++;
        expect(Math.floor(a.t + 1e-9), `${a.t} → ${b.t}`).toBe(Math.floor(b.t - 1e-9)); // în interiorul aceluiași pas
        expect(b.t - a.t).toBeGreaterThanOrEqual(1 - 2 * (MOVE_EDGE + MOVE_JITTER) - 1e-9);
      }
    }
    expect(moves).toBeGreaterThan(plan.movesOD); // mutările între zone + plimbările
  });

  it('durata pasului vine din viteza redării (1 / viteză), între limite', () => {
    expect(secondsPerStepForSpeed(2)).toBe(0.5);
    expect(secondsPerStepForSpeed(1)).toBe(1);
    expect(secondsPerStepForSpeed(4)).toBe(0.25);
    expect(secondsPerStepForSpeed(8)).toBe(SECONDS_PER_STEP_MIN);
    expect(secondsPerStepForSpeed(100)).toBe(SECONDS_PER_STEP_MIN);
    expect(secondsPerStepForSpeed(0.1)).toBe(SECONDS_PER_STEP_MAX);
    for (const bad of [0, -1, NaN, undefined, null]) expect(secondsPerStepForSpeed(bad as number)).toBe(SECONDS_PER_STEP);
    // implicit = 1 / viteza implicită a redării (2 pași/s, src/core/state.ts)
    expect(SECONDS_PER_STEP).toBe(1 / 2);
  });

  it('fără fluxuri: tot exact ținta (doar potrivire)', () => {
    const p2 = planCrowd({ zones: geo.zones.map((z) => ({ id: z.id, quad: z.quad })), outline: geo.outline.pts, entrances: [], occ: steps.map((r) => r.map((z) => z.occupancy)), maxTokens: 200 });
    for (let s = 0; s < p2.steps; s++) expect(p2.counts[s]).toEqual(p2.targets[s]);
    expect(p2.movesOD).toBe(0);
  });

  it('macheta animată: pereții urmăresc ocuparea, bara orei crește, fișierul are animația și încape în buget', async () => {
    const input = { geo, zones: steps[76], pins: true, animation: { steps, od: mob.odPerStep, odZones: mob.zones, seed: SEED } };
    const ex = buildExportScene(input);
    try {
      expect(ex.clip).not.toBeNull();
      expect(ex.clip!.duration).toBeCloseTo((steps.length - 1) * SECONDS_PER_STEP, 5);
      // pereții: la pasul 76, grupul cu starea pasului are înălțimea WALL_HEIGHT(pct) / WALL_HEIGHT(100), celelalte sunt ascunse
      const mixer = new THREE.AnimationMixer(ex.scene);
      mixer.clipAction(ex.clip!).play();
      mixer.setTime(76 * SECONDS_PER_STEP);
      geo.zones.forEach((z, zi) => {
        const o = steps[76][zi];
        for (const lvl of [0, 1, 2] as StatusLevel[]) {
          const g = ex.scene.getObjectByName(`zona_${zi}_${lvl}`)!;
          if (lvl === o.level) expect(g.scale.y, z.id).toBeCloseTo(WALL_HEIGHT(o.pct) / WALL_HEIGHT(100), 4);
          else expect(g.scale.x, z.id).toBeLessThan(0.001);
        }
      });
      const bar = ex.scene.getObjectByName('ceas_bara')!;
      expect(bar.scale.x).toBeCloseTo(76 / (steps.length - 1), 3);
      expect(ex.stats.animation?.withOD).toBe(true);
    } finally { ex.dispose(); }

    // altă viteză (4 pași/s): aceeași machetă, timpul scalat; la pasul 76 aceleași cifre
    const sps4 = secondsPerStepForSpeed(4);
    const ex4 = buildExportScene({ ...input, animation: { ...input.animation, secondsPerStep: sps4 } });
    try {
      expect(ex4.clip!.duration).toBeCloseTo((steps.length - 1) * sps4, 5);
      const mixer = new THREE.AnimationMixer(ex4.scene);
      mixer.clipAction(ex4.clip!).play();
      mixer.setTime(76 * sps4);
      const ci = geo.zones.findIndex((z) => z.id === 'center'), o = steps[76][ci];
      expect(ex4.scene.getObjectByName(`zona_${ci}_${o.level}`)!.scale.y).toBeCloseTo(WALL_HEIGHT(o.pct) / WALL_HEIGHT(100), 4);
      expect(ex4.scene.getObjectByName('ceas_bara')!.scale.x).toBeCloseTo(76 / (steps.length - 1), 3);
    } finally { ex4.dispose(); }

    const r = await buildUSDZFromInput(input);
    const buf = new Uint8Array(await r.blob.arrayBuffer());
    if (process.env.QUICKLOOK_SAVE_ANIM) writeFileSync(process.env.QUICKLOOK_SAVE_ANIM, buf);
    if (process.env.QUICKLOOK_REPORT) console.log(JSON.stringify({ bytes: r.sizeBytes, ms: Math.round(r.stats.ms), triangles: r.stats.triangles, meshes: r.stats.meshes, animation: r.stats.animation }));
    expect(r.sizeBytes).toBeLessThan(BUDGET.bytes);
    const head = new TextDecoder().decode(buf.subarray(0, 4000));
    expect(head).toMatch(/endTimeCode = \d+/);
    expect(head).toMatch(/timeCodesPerSecond = 30/);
    const all = new TextDecoder().decode(buf);
    expect(all).toContain('xformOp:translate.timeSamples');
    expect(all).toContain('xformOp:scale.timeSamples');
  }, 120_000);
});
