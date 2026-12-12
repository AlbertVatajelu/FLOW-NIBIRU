// Harta demo-ului live și legenda (10b §2.9; desenul: 09 §3–§4). Aceeași componentă la operator,
// pe pagina Hartă și pe harta mică din Info.
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { ZONES, inZone, zoneById } from '../../shared/fixture';
import type { Pt } from '../../shared/paths';
import { STATUS_LABEL } from '../../shared/rules';
import type { Point, RouteView, Status, ZoneDef, ZoneId, ZoneState } from '../../shared/types';
import { VENUES, type Cat } from '../../shared/world';
import { VIEW, createBaseMap, ll, runDots, type BaseMap, type DotArea } from './mapBase';
import { StatusShape } from './Status';

export interface MapPoint {
  name: string;
  at: Point;
  minutes?: number;
  labelDir?: 'top' | 'bottom' | 'left' | 'right';
}

interface Props {
  zones: ZoneState[];
  route?: RouteView | null;
  me?: ZoneId | null;
  showDensity?: boolean;
  help?: ZoneId[];
  onVenue?: (index: number) => void;
  cat?: Cat | null;
  picked?: number | null;
  offer?: ZoneId | null;
  onOffer?: () => void;
  friend?: ZoneId | null;
  points?: MapPoint[];
  pad?: number;
}

// Formele stărilor, pe viewBox −3 −3 6 6.
const SHAPE: Record<Status, string> = {
  liber: '<circle r="2.5"/>',
  aglomerat: '<polygon points="0,-2.6 2.6,2.4 -2.6,2.4"/>',
  foarte:
    '<rect x="-2.5" y="-2.5" width="5" height="5" rx="0.7"/><rect x="-0.4" y="-1.6" width="0.8" height="2" fill="#000"/><rect x="-0.4" y="1" width="0.8" height="0.8" fill="#000"/>',
};
// Eticheta unei zone: forma stării și numele scurt; dedesubt (doar de aproape) starea în cuvinte,
// iar la operator și densitatea.
function labelHtml(z: ZoneDef, s: ZoneState, showDensity?: boolean) {
  const more = STATUS_LABEL[s.status] + (showDensity ? ` · ${s.density}%` : '');
  return `<b><svg class="zl-${s.status}" width="11" height="11" viewBox="-3 -3 6 6" aria-hidden="true">${SHAPE[s.status]}</svg>${z.short}</b><span class="zl-more zl-${s.status}">${more}</span>`;
}

// Câte puncte are fiecare zonă la 100%: după mărimea dreptunghiului (doar desen).
const DOTS_AT_FULL = new Map(ZONES.map((z) => [z.id, Math.max(8, Math.round(Math.sqrt(z.w * z.h) / 3))]));
const DOT_AREAS: DotArea[] = ZONES.map((z) => ({ id: z.id, has: (x, y) => inZone(z, x, y) }));
const GATE: Pt = [zoneById('gate_se').x, zoneById('gate_se').y];

export function FestivalMap(props: Props) {
  const { zones, route, me, showDensity, help, onVenue, cat, picked, offer, onOffer, friend, points, pad } = props;
  const el = useRef<HTMLDivElement>(null);
  const base = useRef<BaseMap | null>(null);
  const labels = useRef(new Map<ZoneId, L.Circle>());
  const marks = useRef<L.LayerGroup | null>(null);
  const stands = useRef<L.LayerGroup | null>(null);
  const moved = useRef(false); // omul a mutat sau a mărit harta
  const live = useRef(props); // ultimele proprietăți, pentru bucla punctelor și pentru atingeri
  live.current = props;

  // Montarea: harta, cercurile invizibile ale zonelor (țin etichetele), punctele, atingerea standurilor.
  useEffect(() => {
    const b = createBaseMap(el.current!);
    base.current = b;
    for (const z of ZONES) {
      const circle = L.circle(ll([z.x, z.y]), { radius: z.r, stroke: false, fill: false, interactive: false }).addTo(b.map);
      circle.bindTooltip('', { permanent: true, direction: z.labelDir, className: 'zone-label' });
      labels.current.set(z.id, circle);
    }
    marks.current = L.layerGroup().addTo(b.map);
    stands.current = L.layerGroup().addTo(b.map);
    const stop = runDots(b.map, el.current!, () => {
      const now = live.current.zones;
      const of = (id: string) => now.find((z) => z.id === id);
      return {
        areas: DOT_AREAS,
        target: (id) => (of(id) ? Math.round((Math.min(of(id)!.density, 110) / 100) * DOTS_AT_FULL.get(id)!) : null),
        status: (id) => of(id)?.status ?? null,
        gate: GATE,
        radius: 2.7,
      };
    });
    // O atingere alege standul cel mai apropiat de deget, la cel mult 18 px (doar din categoria filtrată).
    b.map.on('click', (e) => {
      const { onVenue: pick, cat: only } = live.current;
      if (!pick) return;
      let best = -1;
      let bestD = 18;
      for (const v of VENUES) {
        if (only && v.cat !== only) continue;
        const d = b.map.latLngToContainerPoint(ll([v.x, v.y])).distanceTo(e.containerPoint);
        if (d <= bestD) {
          bestD = d;
          best = v.id;
        }
      }
      if (best >= 0) pick(best);
    });
    const move = () => (moved.current = true);
    el.current!.addEventListener('pointerdown', move);
    el.current!.addEventListener('wheel', move);
    return () => {
      stop();
      b.map.remove();
      base.current = null;
      labels.current.clear();
    };
  }, []);

  // Etichetele zonelor.
  useEffect(() => {
    for (const z of ZONES) {
      const s = zones.find((q) => q.id === z.id);
      if (s) labels.current.get(z.id)?.setTooltipContent(labelHtml(z, s, showDensity));
    }
  }, [zones, showDensity]);

  // Standurile: pătrate albe, doar când harta primește onVenue; filtrul scoate celelalte categorii.
  const withStands = !!onVenue;
  useEffect(() => {
    const group = stands.current!;
    group.clearLayers();
    if (!withStands) return;
    const icon = L.divIcon({ className: 'stand-pin', iconSize: undefined });
    for (const v of VENUES) {
      if (cat && v.cat !== cat) continue;
      L.marker(ll([v.x, v.y]), { icon, pane: 'marks', keyboard: false, bubblingMouseEvents: true })
        .bindTooltip(`<b>${v.name}</b>`, { direction: 'top', className: 'venue-tip' })
        .addTo(group);
    }
  }, [withStands, cat]);

  // Stratul de sus: traseul, „tu”, standul ales, prietenul, oferta, punctele de ajutor, cererile de ajutor.
  const routeKey = route ? route.points.map((p) => p.join(',')).join(' ') : '';
  const helpKey = (help ?? []).join(',');
  const pointsKey = (points ?? []).map((p) => `${p.name}:${p.minutes}`).join(',');
  useEffect(() => {
    const group = marks.current!;
    group.clearLayers();
    const ring = (at: Pt, radius: number, className: string) =>
      L.circleMarker(ll(at), { radius, className, pane: 'marks', interactive: false }).addTo(group);

    if (route) {
      const line = route.points.map(ll);
      L.polyline(line, { className: 'route-base', pane: 'marks', interactive: false }).addTo(group);
      L.polyline(line, { className: 'route-flow', pane: 'marks', interactive: false }).addTo(group);
      ring(route.points[route.points.length - 1], 9, 'route-dest');
    }
    if (picked != null) ring([VENUES[picked].x, VENUES[picked].y], 9, 'venue-pick');
    if (friend) ring([zoneById(friend).x, zoneById(friend).y + zoneById(friend).r], 8, 'friend-ring');
    if (offer) {
      const z = zoneById(offer);
      const icon = L.divIcon({ className: 'offer-pin', html: '%', iconSize: [28, 28] });
      L.marker(ll([z.x, z.y]), { icon, pane: 'marks', title: 'Ofertă', alt: 'Ofertă' })
        .on('click', () => live.current.onOffer?.())
        .addTo(group);
    }
    for (const p of points ?? []) {
      const icon = L.divIcon({ className: 'help-pin', html: '+', iconSize: [16, 16] });
      const m = L.marker(ll(p.at), { icon, pane: 'marks', title: p.name, alt: p.name }).addTo(group);
      if (p.labelDir) {
        m.bindTooltip(`${p.name} · <i>${p.minutes} min</i>`, { permanent: true, direction: p.labelDir, className: 'zone-label help-label' });
      }
    }
    for (const id of help ?? []) {
      const z = zoneById(id);
      ring([z.x, z.y], 16, 'sos-ring');
      ring([z.x, z.y], 6, 'sos-dot');
    }
    if (me) {
      // pe marginea de sus a zonei, ca să nu acopere eticheta
      const z = zoneById(me);
      const at: Pt = [z.x, z.y - z.r];
      const r = ring(at, 9, 'me-ring');
      ring(at, 4.5, 'me-dot');
      if ((points ?? []).some((p) => p.labelDir)) {
        // eticheta stă la stânga inelului, nu peste el (vizual/p-04: marginea ei e la ~15 px de centrul inelului)
        r.bindTooltip(`Tu · ${z.short}`, { permanent: true, direction: 'left', offset: [-9, 0], className: 'zone-label help-label me-label' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, me, picked, friend, offer, pointsKey, helpKey]);

  // Încadrarea pe /p: în spațiul rămas liber între bară (124 px sus) și fișă (pad px jos).
  useEffect(() => {
    const b = base.current;
    if (pad === undefined || !b) return;
    if (!route && moved.current) return;
    const e = route ? 40 : 0;
    // un keydown artificial oprește reîncadrarea automată a hărții la redimensionare
    el.current!.dispatchEvent(new KeyboardEvent('keydown'));
    b.map.fitBounds(route ? L.latLngBounds(route.points.map(ll)) : VIEW, {
      paddingTopLeft: [e, 124 + e],
      paddingBottomRight: [e, pad + e],
      maxZoom: 0,
      animate: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, pad]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" aria-label="Harta NIBIRU cu starea zonelor. Se poate mări și muta." />
      <span className="map-note">SIMULARE</span>
      <ul className="sr-only">
        {ZONES.map((z) => {
          const s = zones.find((q) => q.id === z.id);
          return (
            <li key={z.id}>
              {z.name}: {s ? STATUS_LABEL[s.status] : ''}
              {me === z.id ? ' (ești aici)' : ''}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const icon = { width: 14, height: 14, viewBox: '-3 -3 6 6', 'aria-hidden': true } as const;

// Legenda hărții; rândul „Stand” doar pe pagina Hartă.
export function MapLegend({ stands }: { stands?: boolean }) {
  return (
    <ul className="legend" aria-label="Legendă">
      {(['liber', 'aglomerat', 'foarte'] as const).map((s) => (
        <li key={s}>
          <svg {...icon}>
            <StatusShape status={s} x={0} y={0} size={5} />
          </svg>
          {STATUS_LABEL[s]}
        </li>
      ))}
      <li>
        <svg {...icon}>
          <circle className="me-ring" r={2.4} />
          <circle className="me-dot" r={1.1} />
        </svg>
        Tu
      </li>
      <li>
        <svg {...icon}>
          <circle r={2} fill="#0a0a0a" stroke="#fff" strokeWidth={1.2} />
        </svg>
        Puncte simulate, nu persoane reale
      </li>
      {stands && (
        <li>
          <svg {...icon}>
            {/* pătrat alb cu chenar negru (09 §4.8, vizual/p-07); 11 §1.2 dă culorile invers */}
            <rect x={-2} y={-2} width={4} height={4} fill="#fff" stroke="#0a0a0a" strokeWidth={0.6} />
          </svg>
          Stand
        </li>
      )}
      <li>
        <svg {...icon}>
          <polygon points="0,-2.6 2.25,-1.3 2.25,1.3 0,2.6 -2.25,1.3 -2.25,-1.3" fill="#a3a3ad" fillOpacity={0.5} />
        </svg>
        Hexagon gri = gol; colorat = starea zonei
      </li>
    </ul>
  );
}
