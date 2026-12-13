import { describe, expect, it } from 'vitest';
import { ALIGNMENT, affineSummary, facilityCorners, lonLatToMeters, metersToLonLat, metersToUnits, pointInPolygon, unitsToMeters } from '../map/coordinates';
import { geo, readJson } from './helpers';

const close = (a: number, b: number, eps: number) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('T9 · transformarea afină completă', () => {
  it('coeficienții sunt exact cei din aliniere.json', () => {
    const al = readJson<Record<string, number | number[]>>('scripts/data/aliniere.json');
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f'] as const) expect(ALIGNMENT[k]).toBe(al[k]);
    expect([...ALIGNMENT.origin]).toEqual(al.origine);
  });
  it('dus-întors unități → metri → unități (sub 1e-9)', () => {
    for (const [u, v] of [[0, 0], [2000, 1050], [1304.027, 809.359], [773.5, 246], [1877, 1031], [-3401.5, 33275.5]]) {
      const [E, N] = unitsToMeters(u, v);
      const [u2, v2] = metersToUnits(E, N);
      close(u2, u, 1e-9); close(v2, v, 1e-9);
    }
  });
  it('dus-întors lon/lat → metri → lon/lat', () => {
    const [E, N] = lonLatToMeters(28.6456961, 43.9618164);
    const [lon, lat] = metersToLonLat(E, N);
    close(lon, 28.6456961, 1e-12); close(lat, 43.9618164, 1e-12);
  });
  it('valorile de control din 09-harta §1.3: colțurile pânzei și exemplele lucrate', () => {
    const c0 = unitsToMeters(0, 0), c1 = unitsToMeters(2000, 1050);
    close(c0[0], -476.67, 0.01); close(c0[1], 520.11, 0.01);
    close(c1[0], 262.04, 0.01); close(c1[1], -305.54, 0.01);
    // intrarea „General Access Faleza”: (43,9618164 N, 28,6456961 E) → (207,779; −276,164) m → (1876,94; 1031,02) unități
    const m = lonLatToMeters(28.6456961, 43.9618164);
    close(m[0], 207.779, 0.001); close(m[1], -276.164, 0.001);
    const u = metersToUnits(m[0], m[1]);
    close(u[0], 1876.94, 0.01); close(u[1], 1031.02, 0.01);
    // „General Access Parcare” → (773,566; 246,244)
    const p = metersToUnits(...lonLatToMeters(28.6410998, 43.9667806));
    close(p[0], 773.566, 0.01); close(p[1], 246.244, 0.01);
    // Nibiru Arena, centrul în metri (−19,1; −76,8) → (1304,027; 809,359) unități
    const a = metersToUnits(-19.1, -76.8);
    close(a[0], 1304.027, 0.001); close(a[1], 809.359, 0.001);
  });
  it('NU e o scară cu rotație: forfecarea ~2,9° și scările pe axe diferă', () => {
    const s = affineSummary();
    close(s.scale, 0.50311, 1e-4);
    close(s.scaleU, 0.49921, 1e-4);
    close(s.scaleV, 0.50768, 1e-4);
    close(s.rotationUDeg, -19.46, 0.01);
    expect(Math.abs(s.shearDeg)).toBeGreaterThan(2.5);
    // o aproximare scară + rotație ar greși cu metri la marginea pânzei
    const rot = (s.rotationUDeg * Math.PI) / 180;
    const approx = (u: number, v: number): [number, number] => [ALIGNMENT.c + s.scale * (u * Math.cos(rot) + v * Math.sin(rot)), ALIGNMENT.f + s.scale * (u * Math.sin(rot) - v * Math.cos(rot))];
    const [E, N] = unitsToMeters(2000, 1050), [Ea, Na] = approx(2000, 1050);
    expect(Math.hypot(E - Ea, N - Na)).toBeGreaterThan(5);
  });
  it('colțurile facilităților: exemplul Nibiru Arena (09-harta §1.5)', () => {
    const corners = facilityCorners([-19.1, -76.8], 160.6, 108.7, -24.3);
    close(corners[0][0], -114.651, 0.01); close(corners[0][1], -93.29, 0.01);
    const u = metersToUnits(corners[0][0], corners[0][1]);
    close(u[0], 1139.35, 0.01); close(u[1], 902.81, 0.01);
  });
});

describe('orientarea și alinierea (date reale)', () => {
  const g = geo();
  it('geometria generată folosește exact afina: centrul zonei = afina(centrul dreptunghiului)', () => {
    for (const z of g.zones) {
      const [x, y] = z.rectUnits[0], [x2, y2] = z.rectUnits[2];
      const c = unitsToMeters((x + x2) / 2, (y + y2) / 2);
      close(z.center[0], c[0], 0.01); close(z.center[1], c[1], 0.01);
    }
  });
  it('reperele cad în zonele lor: Center Stage în „center”, Arena în „arena”, Hype Play în „hype”', () => {
    const inZone = (fac: string, zone: string) => {
      const f = g.facilities.find((x) => x.name === fac)!, z = g.zones.find((x) => x.id === zone)!;
      return pointInPolygon(f.at, z.quad);
    };
    expect(inZone('Center Stage', 'center')).toBe(true);
    expect(inZone('Nibiru Arena', 'arena')).toBe(true);
    expect(inZone('Hype Play', 'hype')).toBe(true);
    expect(inZone('LIDL', 'lidl')).toBe(true);
  });
  it('fiecare loc (146) e atribuit zonei cu distanța minimă la dreptunghi (08a §2) — confirmă x, y = colțul stânga-sus', () => {
    const dist = (p: [number, number], r: [number, number][]) => {
      const [x0, y0] = r[0], [x1, y1] = r[2];
      const dx = Math.max(x0 - p[0], 0, p[0] - x1), dy = Math.max(y0 - p[1], 0, p[1] - y1);
      return Math.hypot(dx, dy);
    };
    for (const v of g.venues) {
      let best = 0, bd = Infinity;
      g.zones.forEach((z, i) => { const d = dist(v.units, z.rectUnits); if (d < bd) { bd = d; best = i; } });
      expect(best).toBe(v.zoneIndex);
    }
  });
  it('intrările OSM sunt lângă porțile simulării (sub 75 m de dreptunghiul porții)', () => {
    const faleza = g.entrances.find((e) => e.name.includes('Faleza'))!.at;
    const se = g.zones.find((z) => z.id === 'gate_se')!;
    const parcare = g.entrances.find((e) => e.name.includes('Parcare'))!.at;
    const nv = g.zones.find((z) => z.id === 'gate_nv')!;
    expect(Math.hypot(faleza[0] - se.center[0], faleza[1] - se.center[1])).toBeLessThan(75);
    expect(Math.hypot(parcare[0] - nv.center[0], parcare[1] - nv.center[1])).toBeLessThan(75);
  });
  it('marea e la est de incintă (țărmul OSM are E mai mare decât marginea de est a incintei)', () => {
    const maxE = Math.max(...g.outline.pts.map((p) => p[0]));
    const shoreNear = g.coast[0].pts.filter((p) => Math.abs(p[1]) < 100);
    expect(shoreNear.length).toBeGreaterThan(0);
    for (const p of shoreNear) expect(p[0]).toBeGreaterThan(maxE);
  });
  it('conturul, aleile și rețeaua de mers au numerele din 09-harta §1.9', () => {
    expect(g.outline.pts).toHaveLength(56);
    expect(g.alleys).toHaveLength(22);
    expect(g.plazas).toHaveLength(1);
    expect(g.walk.nodes).toHaveLength(473);
    expect(g.facilities).toHaveLength(41);
    // capătul conturului, în unități, e [1778.5, 248] (OUTLINE[0] din walk.generated.ts), cu rotunjirea la 0,5
    const [u, v] = metersToUnits(g.outline.pts[0][0], g.outline.pts[0][1]);
    close(u, 1778.5, 0.26); close(v, 248, 0.26);
  });
});
