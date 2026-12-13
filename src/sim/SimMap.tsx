// Harta simulării pe zile (10a C11; 09 §4.4–§4.8): în Simulare (pe adevăr), la Operator (`plain`, cu cererea de ajutor)
// și în telefonul din HUD (`onVenue`, `me`, `route`, `blind`).
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { HELP, NODE, snap, type Pt } from '../../shared/paths';
import { STATUS_LABEL, statusOf } from '../../shared/rules';
import type { Status } from '../../shared/types';
import { AREAS, CAT_LABEL, VENUES, type Cat } from '../../shared/world';
import { createBaseMap, ll, runDots, type DotArea, type MapPad } from '../components/mapBase';

export const PEOPLE_PER_DOT = 120;

// Pe scenă (harta pe tot ecranul), stațiunea se încadrează între șinele de sticlă; sub 1100 px panourile stau sub hartă.
const STAGE_PAD: MapPad = (w) => (w >= 1100 ? { tl: [392, 84], br: [432, 190] } : null);

// Culorile standurilor pe categorii (diferite de cele din NibiruMap): partenerii nu sunt galbeni (galben = „Aglomerat”).
export const CAT_COLOR: Record<Cat, string> = {
  scena: '#ffffff',
  experienta: '#ffffff',
  sport: '#ffffff',
  music: '#c1a5fc',
  food: '#ffa0d1',
  cafe: '#c1a5fc',
  fashion: '#bce7ff',
  partener: '#7fd6c8',
};

// Zonele punctelor: dreptunghiurile AREAS, cu marginile incluse.
export const DOT_AREAS: DotArea[] = AREAS.map((a) => ({
  id: a.id,
  has: (x, y) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h,
}));

// Punctul de pe aleea cea mai apropiată de centrul dreptunghiului zonei.
export const anchorOf = (z: number): Pt => snap([AREAS[z].x + AREAS[z].w / 2, AREAS[z].y + AREAS[z].h / 2]).at;

const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);

export interface VenueStats {
  id: number;
  visits: number;
  revenue: number;
  transactions: number;
  lost: number;
}

interface Props {
  counts: number[];
  statuses: Status[] | null;
  venues: VenueStats[];
  plain?: boolean;
  onVenue?: (id: number) => void;
  me?: number | null;
  route?: Pt[] | null;
  blind?: boolean;
  sos?: number | null;
  stage?: boolean; // harta e fundalul ecranului, cu panouri peste ea
}

export function SimMap(props: Props) {
  const { counts, statuses, venues, plain, onVenue, me, route, blind, sos, stage } = props;
  const el = useRef<HTMLDivElement>(null);
  const zones = useRef<L.Rectangle[]>([]);
  const stands = useRef<L.Layer[]>([]);
  const marks = useRef<L.LayerGroup | null>(null);
  const live = useRef(props);
  live.current = props;
  const phone = !!onVenue;

  // Montarea: zonele (dreptunghiuri invizibile care țin eticheta), standurile, punctele de ajutor, punctele de oameni.
  useEffect(() => {
    const { map } = createBaseMap(el.current!, live.current.stage ? STAGE_PAD : undefined);
    zones.current = AREAS.map((a) => {
      const r = L.rectangle(L.latLngBounds(ll([a.x, a.y + a.h]), ll([a.x + a.w, a.y])), {
        stroke: false,
        fill: false,
        interactive: false,
      }).addTo(map);
      r.bindTooltip('', { permanent: true, direction: 'center', className: 'zone-label' });
      return r;
    });
    stands.current = VENUES.map((v) => {
      const at = ll([v.x, v.y]);
      const m = phone
        ? L.marker(at, { icon: L.divIcon({ className: 'stand-pin', iconSize: undefined }), pane: 'marks', keyboard: false })
        : L.circleMarker(at, {
            radius: 3.5,
            color: '#000',
            weight: 1.2,
            fillColor: live.current.plain ? '#cfcfcf' : CAT_COLOR[v.cat],
            fillOpacity: 1,
            opacity: 1,
            pane: 'marks',
          });
      m.bindTooltip(`<b>${v.name}</b>`, { direction: 'top', className: 'venue-tip' }).addTo(map);
      return m;
    });
    // Pe telefon, o atingere alege standul cel mai apropiat de deget, la cel mult 18 px.
    if (phone) {
      map.on('click', (e) => {
        let best = -1;
        let bestD = 18;
        for (const v of VENUES) {
          const d = map.latLngToContainerPoint(ll([v.x, v.y])).distanceTo(e.containerPoint);
          if (d <= bestD) {
            bestD = d;
            best = v.id;
          }
        }
        if (best >= 0) live.current.onVenue?.(best);
      });
    }
    for (const h of HELP) {
      L.marker(ll(h.at), {
        icon: L.divIcon({ className: 'help-pin', html: '+', iconSize: [16, 16] }),
        pane: 'marks',
        title: h.name,
        alt: h.name,
      })
        .bindTooltip(h.name, { direction: 'top', className: 'venue-tip' })
        .addTo(map);
    }
    const stop = runDots(map, el.current!, () => {
      const p = live.current;
      return {
        areas: DOT_AREAS,
        target: (id) => {
          const i = AREAS.findIndex((a) => a.id === id);
          return p.blind ? 0 : Math.round(p.counts[i] / PEOPLE_PER_DOT);
        },
        status: (id) => (p.blind || !p.statuses ? null : p.statuses[AREAS.findIndex((a) => a.id === id)]),
        gate: NODE.gate_se,
        radius: 2.2,
      };
    });
    marks.current = L.layerGroup().addTo(map);
    return () => {
      stop();
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La fiecare desenare: eticheta fiecărei zone.
  const labelKey = `${counts.join(',')}|${(statuses ?? []).join(',')}|${blind}`;
  useEffect(() => {
    AREAS.forEach((a, i) => {
      const dens = Math.round((counts[i] / a.cap) * 100);
      const st = statuses?.[i] ?? statusOf(dens);
      zones.current[i].setTooltipContent(
        blind
          ? `<b>${a.short}</b>`
          : `<b class="zl-${st}">${dens}%</b><span class="zl-more zl-${st}">${stage ? a.short : `${a.name} · ${STATUS_LABEL[st]}`}</span>`,
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labelKey]);

  // Când se schimbă datele zilei: indiciul fiecărui stand (pe telefon doar numele).
  useEffect(() => {
    if (phone) return;
    VENUES.forEach((v, i) => {
      const s = venues[i];
      let html = `<b>${v.name}</b><br>${CAT_LABEL[v.cat]} · ${nf(s.visits)} vizite`;
      if (s.transactions) html += `<br>${nf(s.revenue)} lei din ${nf(s.transactions)} vânzări`;
      if (s.lost) html += `<br>${nf(s.lost)} vânzări pierdute la coadă`;
      stands.current[i].setTooltipContent(html);
    });
  }, [venues, phone]);

  // Marcajele: drumul, „tu”, cererea de ajutor.
  const routeKey = route ? route.map((p) => p.join(',')).join(' ') : '';
  useEffect(() => {
    const group = marks.current!;
    group.clearLayers();
    const ring = (at: Pt, radius: number, className: string) =>
      L.circleMarker(ll(at), { radius, className, pane: 'marks', interactive: false }).addTo(group);
    if (route && route.length) {
      const line = route.map(ll);
      L.polyline(line, { className: 'route-base', pane: 'marks', interactive: false }).addTo(group);
      L.polyline(line, { className: 'route-flow', pane: 'marks', interactive: false }).addTo(group);
      ring(route[route.length - 1], 13, 'route-dest');
      ring(route[route.length - 1], 5, 'dest-dot');
    }
    if (me != null) {
      ring(anchorOf(me), 10, 'me-ring');
      ring(anchorOf(me), 5, 'me-dot');
    }
    if (sos != null) {
      ring(anchorOf(sos), 16, 'sos-ring');
      ring(anchorOf(sos), 6, 'sos-dot');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, me, sos]);

  return (
    <div className="map-wrap">
      <div ref={el} className={stage ? 'map map-stage' : 'map map-sim'} aria-label="Harta NIBIRU redesenată, cu zonele, locurile și punctele simulării" />
      <span className="map-note">SIMULARE</span>
    </div>
  );
}

const DOT = { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': true } as const;
const LEGEND_CATS: [string, string][] = [
  ['#ffa0d1', 'Mâncare'],
  ['#c1a5fc', 'Cafenea, bar, music spot'],
  ['#bce7ff', 'Magazine'],
  ['#7fd6c8', 'Parteneri'],
  ['#ffffff', 'Scene, experiențe, sport'],
];

// Legenda hărții simulării (10a C11.1); telefonul nu are legendă.
export function SimLegend({ plain }: { plain?: boolean }) {
  const items: [string, string][] = plain ? [['#cfcfcf', 'Loc din legenda hărții']] : LEGEND_CATS;
  return (
    <ul className="legend" aria-label="Legendă">
      {items.map(([fill, text]) => (
        <li key={text}>
          <svg {...DOT}>
            <circle cx="6" cy="6" r="5" fill={fill} stroke="#000" strokeWidth="1" />
          </svg>
          {text}
        </li>
      ))}
      <li>
        <svg {...DOT}>
          <circle cx="6" cy="6" r="4" fill="#0a0a0a" stroke="#fff" strokeWidth="1.4" />
        </svg>
        1 punct = 120 de oameni simulați
      </li>
      <li>
        <svg {...DOT}>
          <polygon points="6,0.8 10.5,3.4 10.5,8.6 6,11.2 1.5,8.6 1.5,3.4" fill="#a3a3ad" fillOpacity={0.5} />
        </svg>
        Hexagon gri = gol; colorat = starea zonei lui
      </li>
    </ul>
  );
}
