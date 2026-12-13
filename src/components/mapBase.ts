// Baza comună a hărților pe Leaflet (09 §3.5, §4): sistemul de coordonate, straturile desenate,
// opțiunile hărții, punctele simulate și hexagoanele colorate.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MAP } from '../../shared/fixture';
import { snap, walk, type Pt } from '../../shared/paths';
import type { Status } from '../../shared/types';
import { HEXES, HEX_STEP, hexAt, hexPath } from '../map/geo';
import { DETAIL_VIEW, MapBuildingsDetailed, MapGroundDetailed, MapLabelsDetailed } from '../map/NibiruMapDetailed';

// Leaflet are y în sus: punctul (x, y) al hărții devine latLng(1050 − y, x).
export const ll = ([x, y]: Pt | readonly [number, number]) => L.latLng(MAP.h - y, x);
export const bounds = (x0: number, y0: number, x1: number, y1: number) => L.latLngBounds(ll([x0, y1]), ll([x1, y0]));

// Pânza: cuprinde și marea, campingul și străzile.
const CANVAS = bounds(DETAIL_VIEW.x, DETAIL_VIEW.y, DETAIL_VIEW.x + DETAIL_VIEW.w, DETAIL_VIEW.y + DETAIL_VIEW.h);
export const VIEW = bounds(MAP.frame.x0, MAP.frame.y0, MAP.frame.x1, MAP.frame.y1);

// Un strat desenat: un SVG cu viewBox-ul pânzei, în care se randează o componentă React (cu rădăcina ei),
// întins peste pânză ca strat SVG al Leaflet.
function svgLayer(map: L.Map, content: ReactElement, pane?: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `${DETAIL_VIEW.x} ${DETAIL_VIEW.y} ${DETAIL_VIEW.w} ${DETAIL_VIEW.h}`);
  const root = createRoot(svg);
  root.render(content);
  L.svgOverlay(svg, CANVAS, pane ? { pane } : {}).addTo(map);
  // demontarea se amână: unload poate veni în timpul unui render
  map.on('unload', () => setTimeout(() => root.unmount(), 0));
}

export interface BaseMap {
  map: L.Map;
  // adevărat după ce omul a atins harta (pointerdown, wheel sau keydown pe container)
  touched: () => boolean;
}

// Marginile lăsate libere pentru panourile care plutesc peste hartă, în px, după mărimea hărții (null = fără).
export type MapPad = (w: number, h: number) => { tl: [number, number]; br: [number, number] } | null;

export function createBaseMap(el: HTMLElement, pad?: MapPad): BaseMap {
  const map = L.map(el, {
    crs: L.CRS.Simple,
    minZoom: -3,
    maxZoom: 2,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    attributionControl: false,
    zoomControl: false,
    // cu panouri peste hartă, stațiunea se centrează între ele: pânza are voie să iasă mai mult din cadru
    maxBounds: CANVAS.pad(pad ? 0.6 : 0.05),
  });
  const fit = () => {
    const p = pad?.(el.clientWidth, el.clientHeight);
    map.fitBounds(VIEW, { animate: false, ...(p && { paddingTopLeft: p.tl, paddingBottomRight: p.br }) });
  };
  fit();

  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Mărește', zoomOutTitle: 'Micșorează' }).addTo(map);
  // Mențiunea ODbL e obligatorie pe fiecare hartă.
  L.control
    .attribution({ position: 'bottomright', prefix: false })
    .addAttribution('© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>')
    .addTo(map);

  // De aproape (2^zoom ≥ 0,45 px pe unitate): numele facilităților, starea în cuvinte, standuri mai mari.
  const near = () => el.classList.toggle('near', 2 ** map.getZoom() >= 0.45);
  near();
  map.on('zoomend', near);

  let touched = false;
  const touch = () => (touched = true);
  for (const type of ['pointerdown', 'wheel', 'keydown']) el.addEventListener(type, touch);
  const resize = new ResizeObserver(() => {
    map.invalidateSize();
    if (!touched) fit();
  });
  resize.observe(el);
  map.on('unload', () => resize.disconnect());

  const pane = (name: string, z: number, inert = false) => {
    const p = map.createPane(name);
    p.style.zIndex = String(z);
    if (inert) p.style.pointerEvents = 'none';
  };
  pane('dots', 450);
  pane('buildings', 460, true);
  pane('maplabels', 465, true);
  pane('marks', 470);
  svgLayer(map, createElement(MapGroundDetailed));
  svgLayer(map, createElement(MapBuildingsDetailed), 'buildings');
  svgLayer(map, createElement(MapLabelsDetailed, { zones: false }), 'maplabels');

  return { map, touched: () => touched };
}

// ---- punctele simulate (09 §4.4): ilustrează densitatea; nu sunt persoane, iar drumul lor nu vine din model ----
export interface DotArea {
  id: string;
  has: (x: number, y: number) => boolean;
}
interface Dot {
  area: string;
  at: Pt;
  path: Pt[];
  speed: number;
  leaving: boolean;
}
const TRAVEL = 150; // unități/s, în mers între zone
const WANDER = 10; // unități/s, în plimbarea prin zonă

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Locurile unde poate sta un punct într-o zonă: centrele hexagoanelor ei aflate la sub 42 de unități de rețea.
const spots = new WeakMap<DotArea, Pt[]>();
function standPoints(area: DotArea): Pt[] {
  let list = spots.get(area);
  if (!list) {
    const all = HEXES.filter(([x, y]) => area.has(x, y));
    const close = all.filter((h) => snap(h).d < 42);
    list = close.length ? close : all;
    spots.set(area, list);
  }
  return list;
}
function spot(area: DotArea, gate: Pt): Pt {
  const list = standPoints(area);
  if (!list.length) return gate;
  const [x, y] = list[Math.floor(Math.random() * list.length)];
  return [x + (Math.random() * 2 - 1) * 4.5, y + (Math.random() * 2 - 1) * 4.5];
}
const pathTo = (from: Pt, to: Pt): Pt[] => (dist(from, to) < 36 ? [to] : [...walk(from, to).points, to]);

// Un pas al punctelor: aduce fiecare zonă spre ținta ei, apoi mută punctele de-a lungul drumurilor.
function stepDots(dots: Dot[], areas: DotArea[], target: (id: string) => number, gate: Pt, dt: number, instant: boolean) {
  const count = new Map(areas.map((a) => [a.id, 0]));
  for (const d of dots) if (!d.leaving) count.set(d.area, (count.get(d.area) ?? 0) + 1);
  const surplus = () => dots.find((d) => !d.leaving && (count.get(d.area) ?? 0) > target(d.area));

  let short = false;
  for (const area of areas) {
    while (count.get(area.id)! < target(area.id)) {
      const to = spot(area, gate);
      const moved = surplus();
      if (moved) {
        count.set(moved.area, count.get(moved.area)! - 1);
        Object.assign(moved, { area: area.id, path: pathTo(moved.at, to), speed: TRAVEL });
      } else if (instant) {
        dots.push({ area: area.id, at: to, path: [], speed: WANDER, leaving: false });
      } else {
        dots.push({ area: area.id, at: gate, path: pathTo(gate, to), speed: TRAVEL, leaving: false });
      }
      count.set(area.id, count.get(area.id)! + 1);
      if (!instant) break; // cel mult unul pe zonă pe cadru, ca să se vadă fluxul
    }
    if (count.get(area.id)! < target(area.id)) short = true;
  }
  if (!short) {
    for (const area of areas) {
      if (count.get(area.id)! <= target(area.id)) continue;
      const d = dots.find((q) => !q.leaving && q.area === area.id)!;
      Object.assign(d, { leaving: true, path: pathTo(d.at, gate), speed: TRAVEL });
    }
  }

  for (let i = dots.length - 1; i >= 0; i--) {
    const d = dots[i];
    let left = instant ? Infinity : d.speed * dt;
    while (d.path.length && left > 0) {
      const step = dist(d.at, d.path[0]);
      if (step <= left) {
        d.at = d.path.shift()!;
        left -= step;
      } else {
        d.at = [d.at[0] + ((d.path[0][0] - d.at[0]) * left) / step, d.at[1] + ((d.path[0][1] - d.at[1]) * left) / step];
        left = 0;
      }
    }
    if (d.path.length) continue;
    if (d.leaving) {
      dots.splice(i, 1);
      continue;
    }
    if (instant) continue; // așezat direct: cu „reduce motion” punctele stau pe loc
    // A ajuns: se plimbă prin zonă, aproape (cel mult 34 de unități), ca mulțimea să stea în piațetă, nu înșirată pe alei.
    const area = areas.find((a) => a.id === d.area)!;
    let to = spot(area, gate);
    for (let k = 0; k < 5 && dist(d.at, to) > 34; k++) to = spot(area, gate);
    d.path = [to];
    d.speed = WANDER;
  }
}

// Hexagoanele: toată grila ca o singură formă; vecinii la distanța HEX_STEP, pe cele 6 unghiuri.
const GRID = () => new Path2D(HEXES.map((h) => hexPath(h)).join(''));
const HEX_PATHS = () => HEXES.map((h) => new Path2D(hexPath(h)));
const AROUND = [0, 60, 120, 180, 240, 300].map((deg) => [HEX_STEP * Math.cos((deg * Math.PI) / 180), HEX_STEP * Math.sin((deg * Math.PI) / 180)]);
const STATUSES: Status[] = ['liber', 'aglomerat', 'foarte'];

export interface DotsOptions {
  areas: DotArea[];
  // câte puncte are zona; null = fără date (nu se arată nici starea)
  target: (id: string) => number | null;
  // starea zonei; null = starea nu se arată (rămâne doar grila gri)
  status: (id: string) => Status | null;
  gate: Pt;
  radius: number; // px
}

// Canvasul cu hexagoanele și punctele, în stratul „dots”. Întoarce funcția de oprire.
export function runDots(map: L.Map, el: HTMLElement, get: () => DotsOptions): () => void {
  const canvas = L.DomUtil.create('canvas', 'map-dots', map.getPane('dots')) as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const grid = GRID();
  const paths = HEX_PATHS();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const dots: Dot[] = [];
  let zoneOf: { areas: DotArea[]; list: number[] } | null = null;
  let zooming = false;
  let frame = 0;
  let last = performance.now();

  const onZoomStart = () => {
    zooming = true;
    canvas.style.opacity = '0';
  };
  const onZoomEnd = () => {
    zooming = false;
    canvas.style.opacity = '1';
  };
  map.on('zoomstart', onZoomStart);
  map.on('zoomend', onZoomEnd);

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (zooming) return;
    const o = get();
    const shown = o.areas.some((a) => o.target(a.id) !== null);
    stepDots(dots, o.areas, (id) => o.target(id) ?? 0, o.gate, dt, reduce.matches || dots.length === 0);

    // canvasul are mărimea containerului × dpr și urmează harta
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
      canvas.width = size.x * dpr;
      canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    // scara se măsoară pe o distanță mare, pentru că Leaflet rotunjește la pixel
    const origin = map.latLngToContainerPoint(ll([0, 0]));
    const scale = (map.latLngToContainerPoint(ll([1000, 0])).x - origin.x) / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, origin.x * dpr, origin.y * dpr);

    ctx.fillStyle = 'rgba(163, 163, 173, 0.1)';
    ctx.fill(grid);

    if (shown) {
      // hexagonul unui punct primește nivelul 2, cei 6 vecini nivelul 1 (dacă n-aveau deja 2)
      const level = new Map<number, number>();
      for (const d of dots) {
        const h = hexAt(d.at[0], d.at[1]);
        if (h >= 0) level.set(h, 2);
        for (const [dx, dy] of AROUND) {
          const n = hexAt(d.at[0] + dx, d.at[1] + dy);
          if (n >= 0 && level.get(n) !== 2) level.set(n, 1);
        }
      }
      // culoarea = starea zonei în care cade centrul hexagonului; în afara oricărei zone (aleile), „Liber”
      if (zoneOf?.areas !== o.areas) zoneOf = { areas: o.areas, list: HEXES.map(([x, y]) => o.areas.findIndex((a) => a.has(x, y))) };
      const css = getComputedStyle(el);
      for (const status of STATUSES) {
        ctx.fillStyle = css.getPropertyValue(`--${status}`).trim();
        for (const lv of [1, 2]) {
          ctx.globalAlpha = lv === 1 ? 0.3 : 0.66;
          for (const [h, l] of level) {
            if (l !== lv) continue;
            const zone = zoneOf.list[h];
            const s = zone < 0 ? 'liber' : o.status(o.areas[zone].id);
            if (s === status) ctx.fill(paths[h]);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = '#0a0a0a';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2 / scale;
    for (const d of dots) {
      ctx.beginPath();
      ctx.arc(d.at[0], d.at[1], o.radius / scale, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  };
  frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    map.off('zoomstart', onZoomStart);
    map.off('zoomend', onZoomEnd);
    canvas.remove();
  };
}
