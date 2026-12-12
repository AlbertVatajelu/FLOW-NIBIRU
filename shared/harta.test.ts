// Valorile de control ale hărții generate și ale rețelei de mers (09 §1.9, §2.1, §2.4; date/vectori/functii.md).
// În plus față de cele 54 de teste din 15 (a): toleranța e zero.
import { describe, expect, it } from 'vitest';
import { ZONES, helpRoute, routeFrom } from './fixture';
import * as M from './mapReal';
import { EDGES, NODE, P, nearestHelp, snap, type Pt } from './paths';
import { HEXES, hexAt } from '../src/map/geo';
import { SHORE, STREET_LABELS, TREES } from '../src/map/NibiruMapDetailed';

const box = (pts: Pt[]) => [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
const at = (name: string) => M.FACILITIES.find((f) => f.name === name)!.at;

describe('harta generată (09 §1.9)', () => {
  it('straturile: câte elemente, câte puncte, încadrarea', () => {
    const rows: [string, Pt[][], number, number, number[]][] = [
      ['FENCES', M.FENCES, 6, 52, [878, 1822.5, -467.5, 1544]],
      ['ALLEYS', M.ALLEYS, 22, 265, [0, 2727.5, -2417.5, 2718.5]],
      ['PLAZAS', M.PLAZAS, 1, 35, [1702, 1746.5, 910, 953.5]],
      ['LAWNS', M.LAWNS, 29, 538, [-3417.5, 1779.5, -1610.5, 1194.5]],
      ['BEACHES', M.BEACHES, 2, 107, [1677, 2314.5, 406.5, 2719.5]],
      ['COAST', M.COAST, 1, 186, [1698, 3208, 175.5, 8017.5]],
      ['PIER', M.PIER, 2, 7, [2172, 2765, 995.5, 1511.5]],
      ['WRECK', M.WRECK, 1, 10, [2589.5, 2835.5, 937.5, 1074.5]],
      ['RUINS', M.RUINS, 1, 7, [2045.5, 2064, 1334.5, 1354.5]],
      ['PARKING', M.PARKING, 2, 10, [-482, 1132, -888, 1544]],
      ['CAMPING', M.CAMPING, 1, 5, [786.5, 1868, -236, -112]],
      ['ROADS', M.ROADS.map((r) => r.pts), 27, 307, [-3401.5, 2524, -1763.5, 3683.5]],
      ['RAIL', M.RAIL, 3, 187, [-3099, 4225, -9218, 33275.5]],
      ['HOUSES', M.HOUSES, 113, 647, [-173.5, 2835.5, -467.5, 1726.5]],
    ];
    for (const [name, layer, count, points, frame] of rows) {
      expect([name, layer.length, layer.flat().length, ...box(layer.flat())]).toEqual([name, count, points, ...frame]);
    }
    expect(M.BEACHES.map((s) => s.length)).toEqual([47, 60]);
    expect(M.RAIL.map((s) => s.length)).toEqual([178, 4, 5]);
  });

  it('conturul, digul, peronul, intrările, drumurile', () => {
    expect(M.OUTLINE).toHaveLength(56);
    expect(box(M.OUTLINE)).toEqual([746.5, 1877, 183, 1194.5]);
    expect(M.OUTLINE[0]).toEqual([1778.5, 248]);
    expect(M.OUTLINE[55]).toEqual([1778.5, 248]);
    expect(M.PIER).toEqual([
      [[2221, 1023], [2214.5, 1048], [2746.5, 1511.5], [2765, 1486], [2221, 1023]],
      [[2172, 995.5], [2750, 1493.5]],
    ]);
    expect(M.PLATFORM).toEqual([[[694, 2343], [709, 1695]]]);
    expect(M.ENTRANCES).toEqual([
      { name: 'General Access Faleza', at: [1877, 1031] },
      { name: 'General Access Parcare', at: [773.5, 246] },
    ]);
    expect(M.HOUSES[0]).toEqual(M.WRECK[0]);
    expect(M.ROADS.map((r) => `${r.name} (${r.pts.length})`).join('; ')).toBe(
      ' (8);  (19); Strada Aurel Vlaicu (3); Strada Traian Vuia (3);  (3); Strada Mihail Kogălniceanu (8); Strada Henri Coandă (4); Strada Tineretului (28);  (6); Strada Portului (61); Strada Emil Costinescu (13); Strada Emil Costinescu (7);  (2);  (3);  (41);  (5);  (10);  (2);  (3); Strada Unirii (13);  (9);  (31);  (3);  (2);  (3);  (11);  (6)',
    );
  });

  it('facilitățile', () => {
    expect(M.FACILITIES).toHaveLength(41);
    expect(box(M.FACILITIES.flatMap((f) => f.poly))).toEqual([736.5, 1825.5, 220, 946]);
    expect(M.FACILITIES[0]).toEqual({ name: 'Nibiru Arena', kind: 'arena', at: [1304, 809.5], poly: [[1139.5, 903], [1461.5, 929.5], [1468.5, 716], [1147, 689]] });
    const centres: [string, Pt][] = [
      ['Center Stage', [1675, 340]],
      ['Beer Garden', [896.5, 372.5]],
      ['Hype Play', [1595, 820]],
      ['Mina Square', [1483, 594]],
      ['Ferris Wheel', [1016, 449]],
      ['Parc de distracții', [1000, 238]],
      ['Cort Medical', [796.5, 481]],
      ['Medical', [1716.5, 825]],
      ['Help Desk', [1711.5, 519.5]],
      ['Poarta Acces 1', [964, 290.5]],
      ['Poarta Acces 2', [1682.5, 864]],
    ];
    for (const [name, centre] of centres) expect([name, at(name)]).toEqual([name, centre]);
  });

  it('rețeaua WALK', () => {
    const { nodes, edges } = M.WALK;
    expect([nodes.length, edges.length]).toEqual([578, 1121]);
    expect(box(nodes)).toEqual([0, 2727.5, -2417.5, 2718.5]);
    expect(edges.slice(0, 5)).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
    expect([nodes[0], nodes[100], nodes[263], nodes[549], nodes[552]]).toEqual([[1669, 2718.5], [1884, 1031], [786.5, 223], [1661, 382], [1661, 779.5]]);
    const lengths = edges.map(([a, b]) => Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]));
    expect(Math.round(lengths.reduce((s, l) => s + l, 0))).toBe(53086);
    expect(Math.max(...lengths)).toBeCloseTo(542.8, 1);
    // bucățile: 473, 90, 7, 3, 3, 1, 1; cele două noduri izolate sunt 549 și 552
    const root = nodes.map((_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
    for (const [a, b] of edges) root[find(a)] = find(b);
    const sizes = new Map<number, number>();
    nodes.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
    expect([...sizes.values()].sort((a, b) => b - a)).toEqual([473, 90, 7, 3, 3, 1, 1]);
    const used = new Set(edges.flat());
    expect(nodes.map((_, i) => i).filter((i) => !used.has(i))).toEqual([549, 552]);
  });
});

describe('rețeaua la rulare (09 §2) și traseele demo-ului live (functii.md)', () => {
  it('bucata principală: 473 de noduri de la nodul 100, 1.021 de muchii', () => {
    expect([P.length, EDGES.length]).toEqual([473, 1021]);
    expect(P[0]).toEqual([1884, 1031]);
  });

  it('reperele NODE', () => {
    const rows: [keyof typeof NODE, string, number, number, number][] = [
      ['gate_nv', 'Poarta Acces 1', 960.53, 294.11, 5.0],
      ['gate_se', 'Poarta Acces 2', 1709.32, 861.55, 26.9],
      ['center', 'Center Stage', 1667.56, 333.07, 10.2],
      ['beer', 'Beer Garden', 896.31, 372.69, 0.3],
      ['arena', 'Nibiru Arena', 1303.97, 810.2, 0.7],
      ['hype', 'Hype Play', 1598.35, 733.63, 86.4],
    ];
    for (const [key, name, x, y, d] of rows) {
      const s = snap(at(name));
      expect(NODE[key]).toEqual(s.at);
      expect([key, s.at[0].toFixed(2), s.at[1].toFixed(2), s.d.toFixed(1)]).toEqual([key, x.toFixed(2), y.toFixed(2), d.toFixed(1)]);
    }
  });

  // Centrele celor 7 zone din vechiul demo live (vectorii din functii.md); traseele pe alei rămân aceleași.
  const OLD: Record<string, [number, number]> = {
    arena: [1345, 860],
    beraria: [925, 385],
    center: [1690, 345],
    parc: [1075, 282],
    planete: [1085, 640],
    partners: [1118, 432],
    gate: [1762, 930],
  };
  const ids = Object.keys(OLD);

  it('traseele din Center Stage: minutele și numărul de puncte', () => {
    const from = (id: string) => routeFrom(OLD.center, 'center', OLD[id], id);
    expect(ids.filter((id) => id !== 'center').map((id) => `${id} ${from(id).walkMin} min (${from(id).points.length} puncte)`)).toEqual([
      'arena 6 min (19 puncte)',
      'beraria 6 min (26 puncte)',
      'parc 5 min (23 puncte)',
      'planete 6 min (24 puncte)',
      'partners 5 min (23 puncte)',
      'gate 5 min (32 puncte)',
    ]);
  });

  it('punctul de ajutor cel mai apropiat, din centrul fiecărei zone', () => {
    expect(ids.map((id) => `${id} → ${nearestHelp(OLD[id]).name} (${Math.round(nearestHelp(OLD[id]).length)} unități)`)).toEqual([
      'arena → Punct medical (631 unități)',
      'beraria → Cort medical (278 unități)',
      'center → Help Desk (245 unități)',
      'parc → Cort medical (465 unități)',
      'planete → Cort medical (421 unități)',
      'partners → Cort medical (404 unități)',
      'gate → Punct medical (136 unități)',
    ]);
    // Cele 14 zone de acum au fiecare un punct de ajutor, cu drumul pe alei.
    for (const z of ZONES) expect(helpRoute(z.id).route.points.length).toBeGreaterThan(1);
  });
});

describe('hexagoanele și desenul (09 §3.2, §5)', () => {
  it('grila: 4.842 de hexagoane, primul în celula i = 67, j = 1', () => {
    expect(HEXES).toHaveLength(4842);
    expect(HEXES[0].map((v) => v.toFixed(2))).toEqual(['1675.31', '187.00']);
    expect(hexAt(HEXES[0][0], HEXES[0][1])).toBe(0);
  });

  it('copacii: 297, sortați după y', () => {
    const show = (t: { x: number; y: number; r: number }) => [t.x.toFixed(2), t.y.toFixed(2), t.r.toFixed(2)];
    expect(TREES).toHaveLength(297);
    expect(show(TREES[0])).toEqual(['896.79', '222.53', '6.11']);
    expect(show(TREES[296])).toEqual(['1169.83', '1170.20', '5.34']);
  });

  it('țărmul și numele străzilor', () => {
    expect([SHORE.length, SHORE[0], SHORE[60]]).toEqual([61, [1703, 2387.5], [2421, 175.5]]);
    expect(STREET_LABELS.map((s) => [s.name, s.x, s.y, s.angle.toFixed(1), s.length.toFixed(1)])).toEqual([
      ['Strada Aurel Vlaicu', 1011.5, 1375.5, '0.2', '562.0'],
      ['Strada Traian Vuia', 1065.5, 1550.5, '0.5', '466.0'],
      ['Strada Henri Coandă', 1602.25, 1207.5, '0.4', '559.5'],
      ['Strada Tineretului', 1268.5, 3476.25, '88.9', '371.6'],
      ['Strada Portului', 2320, -177, '-65.0', '194.2'],
      ['Strada Emil Costinescu', 1865.5, -669.5, '88.1', '389.2'],
      ['Strada Unirii', 547.5, 2132.25, '-88.9', '861.7'],
    ]);
  });
});
