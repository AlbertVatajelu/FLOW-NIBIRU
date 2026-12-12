// Desenul 2.5D al hărții (09 §5), în unitățile hărții: terenul, construcțiile și etichetele.
// Datele vin din shared/mapReal.ts (OpenStreetMap și facilitățile măsurate); copacii și înălțimile
// clădirilor sunt calculate aici (copacii: generați; înălțimile: estimări pe tip, nu măsurători).
import {
  ALLEYS,
  BEACHES,
  CAMPING,
  COAST,
  ENTRANCES,
  FACILITIES,
  FENCES,
  HOUSES,
  LAWNS,
  OUTLINE,
  PARKING,
  PIER,
  PLATFORM,
  PLAZAS,
  RAIL,
  ROADS,
  RUINS,
  WRECK,
  type Facility,
} from '../../shared/mapReal';
import type { Pt } from '../../shared/paths';
import { AREAS, VENUES } from '../../shared/world';
import { inside } from './geo';
import { C, CAT_COLOR, LANDMARK, SPHERES } from './NibiruMap';

// ---- utilitare (09 §5.1) ----
export const DETAIL_VIEW = { x: 520, y: -330, w: 2600, h: 1950 };

const pts = (p: Pt[], dx = 0, dy = 0) => p.map(([x, y]) => `${x + dx},${y + dy}`).join(' ');
const line = (p: Pt[], dx = 0, dy = 0) => p.map(([x, y], i) => `${i ? 'L' : 'M'} ${x + dx} ${y + dy}`).join(' ');

// Decuparea liniilor la cadru (marginea 400): liniile OSM merg zeci de mii de unități în afara lui,
// iar desenate întregi, mai ales punctat, fac zoomul să sacadeze. Harta arată la fel.
const VX0 = DETAIL_VIEW.x - 400;
const VX1 = DETAIL_VIEW.x + DETAIL_VIEW.w + 400;
const VY0 = DETAIL_VIEW.y - 400;
const VY1 = DETAIL_VIEW.y + DETAIL_VIEW.h + 400;
function vline(p: Pt[]): string {
  let d = '';
  let open = false;
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1];
    const [bx, by] = p[i];
    const keep = Math.max(ax, bx) >= VX0 && Math.min(ax, bx) <= VX1 && Math.max(ay, by) >= VY0 && Math.min(ay, by) <= VY1;
    if (keep) d += `${open ? '' : `M ${ax} ${ay} `}L ${bx} ${by} `;
    open = keep;
  }
  return d.trim();
}

// Media vârfurilor listate, inclusiv punctul de închidere repetat.
const centroid = (p: Pt[]): Pt => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const fac = (name: string) => FACILITIES.find((f) => f.name === name)!;

// Marea: generatorul dă doar linia țărmului; poligonul se închide la x = 3600.
export const SHORE: Pt[] = COAST[0].filter(([, y]) => y > -900 && y < 2400);
const SEA: Pt[] = [...SHORE, [3600, SHORE[SHORE.length - 1][1]], [3600, SHORE[0][1]]];

// ---- copacii (09 §5.2): generați o dată, în peluzele reale ----
function segmentDistance(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
export const TREES: { x: number; y: number; r: number }[] = (() => {
  // Park–Miller „minimal standard”, pornit de la 11.
  let state = 11;
  const next = () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
  const trees: { x: number; y: number; r: number }[] = [];
  for (const lawn of LAWNS) {
    const xs = lawn.map((p) => p[0]);
    const ys = lawn.map((p) => p[1]);
    for (let gx = Math.min(...xs); gx < Math.max(...xs); gx += 24) {
      for (let gy = Math.min(...ys); gy < Math.max(...ys); gy += 24) {
        const x = gx + 16 * next() - 8;
        const y = gy + 16 * next() - 8;
        if (!inside(lawn, x, y) || !inside(OUTLINE, x, y)) continue;
        if (next() < 0.35) continue;
        const p: Pt = [x, y];
        if (ALLEYS.some((a) => a.some((q, i) => i > 0 && segmentDistance(p, a[i - 1], q) < 14))) continue;
        if (FACILITIES.some((f) => inside(f.poly, x, y) || Math.hypot(x - f.at[0], y - f.at[1]) < 18)) continue;
        if (VENUES.some((v) => Math.hypot(x - v.x, y - v.y) < 16)) continue;
        if (SPHERES.some((s) => Math.hypot(x - s.x, y - s.y) < s.r + 10)) continue;
        trees.push({ x, y, r: 5 + 5 * next() });
      }
    }
  }
  return trees.sort((a, b) => a.y - b.y); // ca să se acopere corect
})();

// Standurile mici: fără cele 14 locuri care au deja o clădire sau un desen propriu.
const STALLS = VENUES.filter((v) => !LANDMARK.includes(v.name));

// ---- terenul (09 §5.3) ----
function Court({ f }: { f: Facility }) {
  const [a, b, c, d] = f.poly;
  const mid = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const [m1, m2] = [mid(a, b), mid(c, d)];
  return (
    <g stroke="#c98a6a" fill="none">
      <polygon points={pts(f.poly)} fill="#33241f" strokeWidth={1.5} />
      <line x1={m1[0]} y1={m1[1]} x2={m2[0]} y2={m2[1]} strokeWidth={1} />
      <circle cx={f.at[0]} cy={f.at[1]} r={4} strokeWidth={1} />
    </g>
  );
}

export function MapGroundDetailed() {
  const arena = fac('Nibiru Arena');
  const rink = fac('Energy Games Roller Rink');
  const [r1, r2, r3, r4] = rink.poly;
  const mid = (p: Pt, q: Pt) => `${(p[0] + q[0]) / 2},${(p[1] + q[1]) / 2}`;
  const round = { strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  const named = ROADS.filter((r) => r.name);
  return (
    <g>
      <defs>
        <pattern id="nmd-park" width={12} height={12} patternUnits="userSpaceOnUse" patternTransform="rotate(-20)">
          <rect width={12} height={12} fill="#16151b" />
          <line x1={6} y1={0} x2={6} y2={12} stroke="#2c2a34" strokeWidth={1.5} />
        </pattern>
        <pattern id="nmd-camp" width={26} height={22} patternUnits="userSpaceOnUse">
          <rect width={26} height={22} fill="#122019" />
          <polygon points="4,16 9,8 14,16" fill="#f4dbe8" opacity={0.35} />
          <polygon points="16,8 20,2 24,8" fill="#bce7ff" opacity={0.3} />
        </pattern>
        <pattern id="nmd-field" width={18} height={18} patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
          <rect width={18} height={18} fill="#231622" />
          <path d="M 9 0 L 9 18 M 0 9 L 18 9" stroke="#3a2236" strokeWidth={1} />
        </pattern>
        <linearGradient id="nm-led" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={C.purple} />
          <stop offset="0.5" stopColor={C.pink} />
          <stop offset="1" stopColor={C.purple} />
        </linearGradient>
        {SPHERES.map((s, i) => (
          <radialGradient key={i} id={`nm-s${i}`} cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor={s.light} />
            <stop offset="1" stopColor={s.dark} />
          </radialGradient>
        ))}
        <linearGradient id="nmd-sea" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0f2c40" />
          <stop offset="1" stopColor="#071725" />
        </linearGradient>
      </defs>

      <rect x={120} y={-730} width={3400} height={2750} fill={C.outside} />
      <polygon points={pts(SEA)} fill="url(#nmd-sea)" />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={line(SHORE, 26 + 34 * i, -8 - 10 * i)} stroke={C.seaLine} strokeWidth={2} fill="none" opacity={0.6 - 0.13 * i} />
      ))}
      {BEACHES.map((b, i) => (
        <polygon key={i} points={pts(b)} fill={C.beach} stroke="#3a352d" strokeWidth={2} />
      ))}
      <path d={line(SHORE)} stroke="#6f6a5c" opacity={0.5} strokeWidth={2.5} fill="none" />
      {PARKING.map((p, i) => (
        <polygon key={i} points={pts(p)} fill="url(#nmd-park)" stroke="#2c2a34" strokeWidth={2} />
      ))}
      {CAMPING.map((p, i) => (
        <polygon key={i} points={pts(p)} fill="url(#nmd-camp)" stroke="#24382c" strokeWidth={3} />
      ))}

      {/* străzile, în trei treceri: marginea, carosabilul, linia din mijloc (doar cele cu nume) */}
      <g {...round}>
        {ROADS.map((r, i) => (
          <path key={i} d={vline(r.pts)} stroke="#121117" strokeWidth={r.name ? 22 : 13} />
        ))}
        {ROADS.map((r, i) => (
          <path key={i} d={vline(r.pts)} stroke="#26242d" strokeWidth={r.name ? 17 : 9} />
        ))}
        {named.map((r, i) => (
          <path key={i} d={vline(r.pts)} stroke="#3a3744" strokeWidth={1.2} strokeDasharray="10 12" />
        ))}
      </g>
      {PLATFORM.map((p, i) => (
        <polygon key={i} points={pts(p)} fill="#2c2a34" stroke="#3d3947" strokeWidth={2} />
      ))}
      {RAIL.map((r, i) => (
        <path key={i} d={vline(r)} stroke="#2a2932" strokeWidth={11} strokeDasharray="2 9" fill="none" />
      ))}
      {RAIL.map((r, i) => (
        <path key={i} d={vline(r)} stroke="#3b3945" strokeWidth={1.5} fill="none" />
      ))}
      {PIER.map((p, i) => (
        <path key={i} d={line(p)} stroke="#4a4757" strokeWidth={16} strokeLinecap="round" fill="none" />
      ))}
      {PIER.map((p, i) => (
        <path key={i} d={line(p)} stroke="#6b6779" strokeWidth={9} strokeLinecap="round" fill="none" />
      ))}

      {/* incinta, ridicată de umbra ei */}
      <polygon points={pts(OUTLINE, 0, 7)} fill="#000" stroke="#000" strokeWidth={14} strokeLinejoin="round" />
      <polygon points={pts(OUTLINE)} fill={C.ground} stroke={C.groundEdge} strokeWidth={10} strokeLinejoin="round" />
      {LAWNS.map((l, i) => (
        <polygon key={i} points={pts(l)} fill={C.lawn} stroke="#1a3324" strokeWidth={3} strokeLinejoin="round" />
      ))}
      {PLAZAS.map((p, i) => (
        <polygon key={i} points={pts(p)} fill={C.plaza} />
      ))}
      <g {...round}>
        {ALLEYS.map((a, i) => (
          <path key={i} d={vline(a)} stroke={C.alleyEdge} strokeWidth={19} />
        ))}
        {ALLEYS.map((a, i) => (
          <path key={i} d={vline(a)} stroke={C.alley} strokeWidth={14} />
        ))}
        {ALLEYS.map((a, i) => (
          <path key={i} d={vline(a)} stroke="#4a4656" strokeWidth={1} strokeDasharray="1 7" />
        ))}
      </g>
      <polygon points={pts(arena.poly)} fill="url(#nmd-field)" />
      <polygon points={pts(fac('Mina Square').poly)} fill="#46405a" stroke={C.purple} strokeOpacity={0.5} strokeWidth={1.5} />
      <Court f={fac('Basketball Court')} />
      <polygon points={pts(rink.poly)} fill="#262231" stroke={C.purple} strokeWidth={1.5} strokeLinejoin="round" />
      <polygon points={[mid(r1, r2), mid(r2, r3), mid(r3, r4), mid(r4, r1)].join(' ')} fill="none" stroke={C.purple} strokeOpacity={0.5} strokeWidth={1.2} />
      {RUINS.map((r, i) => (
        <polygon key={i} points={pts(r)} fill="#2e2b26" stroke="#5c564a" strokeWidth={2} strokeDasharray="4 3" />
      ))}
      {FENCES.map((f, i) => (
        <path key={i} d={vline(f)} fill="none" stroke="#8d88a0" opacity={0.35} strokeWidth={1.5} strokeDasharray="3 4" />
      ))}
    </g>
  );
}

// ---- înălțimile și extrudarea (09 §5.4) ----
const STYLE: Record<string, { z: number; top: string; side: string }> = {
  arena: { z: 5, top: '#3a2438', side: '#1e1220' },
  scena: { z: 24, top: '#4a2540', side: '#7a3a6a' },
  backstage: { z: 7, top: '#3d3947', side: '#24222b' },
  berarie: { z: 15, top: '#55506a', side: '#2f2b3a' },
  hype: { z: 13, top: '#2c2835', side: '#1c1a22' },
  lidl: { z: 14, top: '#2d5a8c', side: '#1b3654' },
  teatru: { z: 16, top: '#3b2f5c', side: '#241b3a' },
  medical: { z: 10, top: '#f2f0f7', side: '#8c8a96' },
  wc: { z: 8, top: '#2f5d7c', side: '#1b3648' },
  info: { z: 7, top: '#bce7ff', side: '#5b7d8f' },
  topup: { z: 6, top: '#ffa0d1', side: '#8c4f6f' },
  poarta: { z: 9, top: '#4b4658', side: '#2a2732' },
  vip: { z: 3, top: '#3a3122', side: '#1f1a12' },
};
const HOUSE = { z: 5, top: '#2a2833', side: '#18171d' };
// De la nord la sud, ca să se acopere corect.
const RAISED = FACILITIES.filter((f) => STYLE[f.kind]).sort((a, b) => a.at[1] - b.at[1]);

// O construcție: baza, câte un patrulater pe fiecare latură, apoi acoperișul mutat cu (0, −z).
function Roof({ poly, z, top, side, roof }: { poly: Pt[]; z: number; top: string; side: string; roof?: React.SVGProps<SVGPolygonElement> }) {
  return (
    <g>
      <polygon points={pts(poly)} fill={side} />
      {poly.map((p, i) => {
        const q = poly[(i + 1) % poly.length];
        return <polygon key={i} points={`${p[0]},${p[1]} ${q[0]},${q[1]} ${q[0]},${q[1] - z} ${p[0]},${p[1] - z}`} fill={side} />;
      })}
      <polygon points={pts(poly, 0, -z)} fill={top} stroke="#000" strokeWidth={1} strokeOpacity={0.25} {...roof} />
    </g>
  );
}

const SYSTEM_FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

function Raised({ f }: { f: Facility }) {
  const { z, top, side } = STYLE[f.kind];
  const [x, y] = f.at;
  const scena = f.kind === 'scena';
  return (
    <g>
      <Roof
        poly={f.poly}
        z={z}
        top={top}
        side={scena ? 'url(#nm-led)' : side}
        roof={scena ? { stroke: C.pink, strokeOpacity: 0.7, strokeWidth: 1.5 } : f.kind === 'vip' ? { stroke: '#e9c46a', strokeOpacity: 1, strokeWidth: 1.5, strokeDasharray: '3 2' } : undefined}
      />
      {f.kind === 'medical' && (
        <g fill="#e5484d">
          <rect x={x - 2} y={y - z - 7} width={4} height={14} />
          <rect x={x - 7} y={y - z - 2} width={14} height={4} />
        </g>
      )}
      {f.kind === 'wc' && (
        <text x={x} y={y - z + 3.5} fontSize={9} fontWeight={800} fill="#fff" textAnchor="middle" fontFamily={SYSTEM_FONT}>
          WC
        </text>
      )}
      {f.kind === 'info' && (
        <text x={x} y={y - z + 3} fontSize={8} fontWeight={800} fill="#000" textAnchor="middle" fontFamily={SYSTEM_FONT}>
          i
        </text>
      )}
      {f.kind === 'hype' &&
        [0, 1, 2, 3, 4, 5].map((k) => <rect key={k} x={x - 40 + 14 * k} y={y - z - 6 + 8 * (k % 2)} width={9} height={9} fill={C.pink} opacity={0.55} />)}
      {f.kind === 'lidl' && <circle cx={x} cy={y - z} r={8} fill={C.blue} opacity={0.8} />}
    </g>
  );
}

// ---- construcțiile (09 §5.5) ----
export function MapBuildingsDetailed() {
  const arena = fac('Nibiru Arena');
  const [wx, wy] = fac('Ferris Wheel').at;
  const [cx, cy] = fac('Parc de distracții').at;
  const spokes = Array.from({ length: 10 }, (_, k) => {
    const a = (k * 36 * Math.PI) / 180;
    return [wx + 26 * Math.cos(a), wy - 6 + 26 * Math.sin(a)];
  });
  return (
    <g>
      <g fill="#000" opacity={0.42}>
        {RAISED.map((f, i) => (
          <polygon key={i} points={pts(f.poly, 0.55 * STYLE[f.kind].z, 0.3 * STYLE[f.kind].z)} />
        ))}
        {HOUSES.map((h, i) => (
          <polygon key={i} points={pts(h, 4, 2.5)} />
        ))}
        {STALLS.map((v) => (
          <rect key={v.id} x={v.x - 2.8} y={v.y - 2.5} width={11} height={8} rx={1.5} />
        ))}
        {TREES.map((t, i) => (
          <ellipse key={i} cx={t.x + 0.5 * t.r} cy={t.y + 0.6 * t.r} rx={t.r} ry={0.5 * t.r} />
        ))}
        {SPHERES.map((s, i) => (
          <ellipse key={i} cx={s.x + 0.55 * s.r} cy={s.y + 0.7 * s.r} rx={s.r} ry={0.42 * s.r} />
        ))}
      </g>

      {HOUSES.map((h, i) => (
        <Roof key={i} poly={h} {...HOUSE} />
      ))}
      {WRECK.map((w, i) => (
        <g key={i}>
          <polygon points={pts(w)} fill="#5a3324" stroke="#8a4a2c" strokeWidth={2.5} />
          <polygon points={pts(w, 0, -3)} fill="none" stroke="#2a160f" strokeWidth={1} strokeDasharray="6 5" />
        </g>
      ))}
      {TREES.map((t, i) => (
        <g key={i}>
          <circle cx={t.x} cy={t.y} r={t.r} fill="#1f4a30" />
          <circle cx={t.x - 0.28 * t.r} cy={t.y - 0.3 * t.r} r={0.55 * t.r} fill="#2f6a44" />
        </g>
      ))}

      {/* Arena: doar zidul, fără acoperiș */}
      <polygon points={pts(arena.poly)} fill="none" stroke="#5a3a56" strokeWidth={5} strokeLinejoin="round" />
      <polygon points={pts(arena.poly, 0, -4)} fill="none" stroke={C.pink} strokeOpacity={0.35} strokeWidth={1.5} />
      {RAISED.filter((f) => f.kind !== 'arena').map((f) => (
        <Raised key={f.name} f={f} />
      ))}

      {STALLS.map((v) => (
        <g key={v.id}>
          <rect x={v.x - 5.5} y={v.y - 4} width={11} height={8} fill={CAT_COLOR[v.cat]} />
          <rect x={v.x - 5.5} y={v.y - 9} width={11} height={8} rx={1.5} fill={C.top} />
        </g>
      ))}
      {SPHERES.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={`url(#nm-s${i})`} />
      ))}
      <ellipse cx={912} cy={748} rx={31} ry={8} fill="none" stroke="#d9cfc0" strokeWidth={2.5} transform="rotate(-14 912 748)" />

      {/* roata panoramică */}
      <g fill="none">
        <path d={`M ${wx} ${wy - 4} L ${wx - 13} ${wy + 28} M ${wx} ${wy - 4} L ${wx + 13} ${wy + 28}`} stroke="#8d88a0" strokeWidth={2.5} />
        <circle cx={wx} cy={wy - 6} r={26} stroke={C.pink} strokeWidth={2.5} />
        {spokes.map(([x, y], k) => (
          <line key={k} x1={wx} y1={wy - 6} x2={x} y2={y} stroke={C.pink} strokeWidth={1} opacity={0.6} />
        ))}
        {spokes.map(([x, y], k) => (
          <circle key={k} cx={x} cy={y} r={3} fill={C.pink} />
        ))}
      </g>
      {/* caruselul */}
      <polygon points={`${cx - 14},${cy} ${cx},${cy - 20} ${cx + 14},${cy}`} fill="#f4dbe8" opacity={0.85} />
      <rect x={cx - 12} y={cy} width={24} height={9} fill="#e58abb" opacity={0.85} />

      {/* intrările din OSM: pin-picătură roz, cu o săgeată neagră spre dreapta */}
      {ENTRANCES.map(({ at: [x, y] }, i) => (
        <g key={i}>
          <path d={`M ${x} ${y + 12} L ${x - 11.37} ${y - 3.83} A 14 14 0 1 1 ${x + 11.37} ${y - 3.83} Z`} fill={C.pink} stroke="#000" strokeWidth={1.5} />
          <path d={`M ${x - 6} ${y - 12} L ${x + 4} ${y - 12} M ${x} ${y - 16} L ${x + 4} ${y - 12} L ${x} ${y - 8}`} fill="none" stroke="#000" strokeWidth={2} strokeLinecap="round" />
        </g>
      ))}
    </g>
  );
}

// ---- etichetele (09 §5.6) ----
const AROUND: { text: string; at: Pt; rot?: number }[] = [
  { text: 'MAREA NEAGRĂ', at: [2900, 500], rot: -72 },
  { text: 'PLAJA COSTINEȘTI', at: centroid(BEACHES[0]), rot: -72 },
  { text: 'EPAVA EVANGELIA', at: [WRECK[0][0][0] + 60, WRECK[0][0][1] - 40] },
  { text: 'DIGUL', at: centroid(PIER[0]) },
  { text: 'CAMPING', at: centroid(CAMPING[0]) },
  { text: 'COSTINEȘTI', at: [1250, 1450] },
  { text: 'CALEA FERATĂ', at: [650, 500], rot: -86 },
  { text: 'CAZEMATĂ', at: centroid(RUINS[0]) },
];

// Numele străzii, pe cel mai lung segment al ei (peste 120 de unități); doar prima apariție a fiecărui nume.
export const STREET_LABELS: { name: string; x: number; y: number; angle: number; length: number }[] = (() => {
  const seen = new Set<string>();
  const labels = [];
  for (const road of ROADS) {
    if (!road.name) continue;
    let best = { length: 0, i: 1 };
    for (let i = 1; i < road.pts.length; i++) {
      const length = Math.hypot(road.pts[i][0] - road.pts[i - 1][0], road.pts[i][1] - road.pts[i - 1][1]);
      if (length > best.length) best = { length, i };
    }
    if (best.length <= 120 || seen.has(road.name)) continue;
    seen.add(road.name);
    const [a, b] = [road.pts[best.i - 1], road.pts[best.i]];
    let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180; // ca textul să nu stea cu capul în jos
    labels.push({ name: road.name, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, angle, length: best.length });
  }
  return labels;
})();

const FAC_LABELS: [text: string, facility: string][] = [
  ['SCENA 01', 'Scena 01'],
  ['SCENA 02', 'Scena 02'],
  ['ULTRA VIP', 'Ultra VIP'],
  ['THE FOOL', 'The Fool'],
  ['SPACE THEATER', 'Nibiru Space Theater'],
  ['MINA', 'Mina Square'],
  ['BEER GARDEN', 'Beer Garden'],
  ['CORT MEDICAL', 'Cort Medical'],
  ['POARTA ACCES 1', 'Poarta Acces 1'],
  ['POARTA ACCES 2', 'Poarta Acces 2'],
  ['HELP DESK', 'Help Desk'],
  ['ROATA', 'Ferris Wheel'],
  ['ROLLER RINK', 'Energy Games Roller Rink'],
];

// Aplicația: zones oprit, small pornit (numele facilităților se văd doar de aproape, prin clasa fac-labels).
export function MapLabelsDetailed({ small = true, zones = true }: { small?: boolean; zones?: boolean }) {
  return (
    <g fontFamily={SYSTEM_FONT} fontWeight={700} textAnchor="middle">
      <g fill="#fff" opacity={0.25} fontSize={15} letterSpacing={3}>
        {AROUND.map((l) => (
          <text key={l.text} x={l.at[0]} y={l.at[1]} transform={l.rot ? `rotate(${l.rot} ${l.at[0]} ${l.at[1]})` : undefined}>
            {l.text}
          </text>
        ))}
      </g>
      {/* opacitatea e pe text: înlocuiește 0,25, nu se înmulțește cu ea */}
      <g fill="#fff" fontSize={10} letterSpacing={1.5}>
        {STREET_LABELS.map((s) => (
          <text key={s.name} x={s.x} y={s.y + 4} opacity={0.7} transform={`rotate(${s.angle} ${s.x} ${s.y})`}>
            {s.name.toUpperCase()}
          </text>
        ))}
      </g>
      {zones && (
        <g fontSize={12} letterSpacing={1.4} fill="#fff" fillOpacity={0.86} stroke="#000" strokeOpacity={0.75} strokeWidth={3.5} paintOrder="stroke">
          {AREAS.filter((a) => !a.id.startsWith('gate')).map((a) => (
            <text key={a.id} x={a.x + a.w / 2} y={a.y + a.h / 2}>
              {a.short.toUpperCase()}
            </text>
          ))}
        </g>
      )}
      {small && (
        <g className="fac-labels" fontSize={8} letterSpacing={0.8} fill="#bce7ff" fillOpacity={0.9} stroke="#000" strokeOpacity={0.8} strokeWidth={3} paintOrder="stroke">
          {FAC_LABELS.map(([text, name]) => (
            <text key={text} x={fac(name).at[0]} y={fac(name).at[1] + 16}>
              {text}
            </text>
          ))}
        </g>
      )}
    </g>
  );
}
