// Pagina Acasă, /p (10c §4.1; textele: 12 §6.4).
import { useEffect, useRef, useState } from 'react';
import { DAY_LABEL, OPTIONS, ZONES, routeBetween, zoneById } from '../../shared/fixture';
import { MapBuildingsDetailed, MapGroundDetailed } from '../map/NibiruMapDetailed';
import type { PublicState } from '../../shared/types';
import type { Cat } from '../../shared/world';
import { SimBadge, StatusChip, StatusShape } from '../components/Status';
import { FlowField } from './FlowField';
import { Orrery } from './Orrery';
import { Plus, type Sel } from './ParticipantApp';
import { Link, type Page } from './route';
import { useReveal } from './scroll';

const OSM = 'https://www.openstreetmap.org/copyright';

// Orele se compară în minute, cu orele sub 12 mutate după miezul nopții (ca 00:30 să vină după 23:00).
function minuteOf(hhmm: string): number | null {
  const m = /^(\d\d):(\d\d)/.exec(hhmm);
  if (!m) return null; // „deschis în demo” nu are oră
  const h = Number(m[1]);
  return (h < 12 ? h + 24 : h) * 60 + Number(m[2]);
}

// „Urmează aici”: doar programul din zona omului, cu începutul la ora simulată sau după ea (03 R11).
function nextHere(state: PublicState) {
  const zone = state.zones.find((z) => z.id === state.me.zoneId)!;
  if (zone.status !== 'liber' || state.message || state.emergency) return null;
  const now = minuteOf(state.clock)!;
  return (
    OPTIONS.filter((o) => o.zoneId === state.me.zoneId)
      .map((o) => ({ o, start: minuteOf(o.time) }))
      .filter((x): x is { o: (typeof OPTIONS)[number]; start: number } => x.start !== null && x.start >= now)
      .sort((a, b) => a.start - b.start)[0]?.o ?? null
  );
}

// Cele 5 valuri din subsol: mai lungi, mai înalte și mai stinse spre jos.
const WAVES = [0, 1, 2, 3, 4].map((k) => {
  const wl = 200 + 55 * k;
  const amp = 5 + 2.2 * k;
  const base = 20 + 21 * k;
  let points = '';
  for (let x = -wl; x <= 1600 + wl; x += 10) {
    points += `${x},${(base + amp * Math.sin((2 * Math.PI * x) / wl)).toFixed(2)} `;
  }
  return { wl, points, duration: 10 + 4 * k, opacity: 0.7 - 0.12 * k };
});

const ROUTE = routeBetween('center', 'planete')!;
// Harta reală de sub drumul de exemplu: doar terenul și construcțiile, desenată o singură dată.
const LINE_MAP = (
  <svg className="line-map" viewBox="700 150 1230 1065" aria-hidden="true">
    <MapGroundDetailed />
    <MapBuildingsDetailed />
  </svg>
);
const ROUTE_D = 'M' + ROUTE.points.map((p) => p.join(' ')).join(' L');

export function Home({
  state,
  go,
  openMap,
  pickCat,
  askHelp,
}: {
  state: PublicState;
  go: (p: Page) => void;
  openMap: (s?: Sel) => void;
  pickCat: (c: Cat) => void;
  askHelp: () => void;
}) {
  useReveal();
  const { me } = state;
  const myZone = state.zones.find((z) => z.id === me.zoneId)!;
  const free = state.zones.filter((z) => z.status === 'liber').length;
  const next = nextHere(state);

  // Grosimile liniei din „Cum merge” rămân în pixeli de ecran: --u = 1 / scara desenului.
  const over = useRef<SVGSVGElement>(null);
  const [u, setU] = useState(3);
  useEffect(() => {
    const measure = () => {
      const a = over.current?.getScreenCTM()?.a;
      if (a) setU(1 / a);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const start = ROUTE.points[0];
  const end = ROUTE.points[ROUTE.points.length - 1];

  return (
    <div className="home">
      <header className="hero">
        <FlowField />
        <div className="grain" />
        <div className="hero-scrim" />
        <div className="hero-copy">
          <p className="eyebrow">{DAY_LABEL} · NIBIRU, Costinești</p>
          <h1 className="display h-hero">
            <span className="ln">Mergi pe unde</span>
            <span className="ln ln-open">e liber.</span>
          </h1>
          <p className="hero-sub">Vezi cât de plină e fiecare zonă și drumul spre una mai liberă.</p>

          <section className="card acum" aria-label="Acum">
            <div className="acum-head">
              <span className="eyebrow">Acum · {state.clock}</span>
              <SimBadge />
            </div>
            <p className="acum-where">
              <span>
                <small>Ești la</small>
                <strong>{zoneById(me.zoneId).name}</strong>
              </span>
              <StatusChip status={myZone.status} />
            </p>
            <ul className="rows">
              <li className="row">
                <span className="row-main">
                  <span>
                    <strong>
                      {free} din {ZONES.length} zone
                    </strong>{' '}
                    sunt libere
                  </span>
                </span>
                <span className="acum-dots" aria-hidden="true">
                  {state.zones.map((z) => (
                    <svg key={z.id} width="12" height="12" viewBox="-3 -3 6 6">
                      <StatusShape status={z.status} x={0} y={0} size={5} />
                    </svg>
                  ))}
                </span>
              </li>
              {next && (
                <li className="row">
                  <span className="row-main">
                    <span>
                      Urmează aici: <strong>{next.name}</strong>
                    </span>
                  </span>
                  <span className="row-side">{next.time.slice(0, 5)}</span>
                </li>
              )}
            </ul>
            <Link to="harta" go={go} className="btn btn-primary">
              Vezi harta
            </Link>
          </section>
        </div>
      </header>

      <section className="sec">
        <div className="sec-head" data-rv>
          <p className="eyebrow">Ce găsești în FLOW</p>
          <h2 className="display h-sec">Totul pe o singură hartă.</h2>
        </div>
        <div className="xgrid">
          <button className="xcard" data-rv onClick={() => openMap()}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <path d="M22 4 L37.6 13 L37.6 31 L22 40 L6.4 31 L6.4 13 Z" />
              <path d="M22 14 L30.7 19 L30.7 29 L22 34 L13.3 29 L13.3 19 Z" />
            </svg>
            <strong>Harta, cu starea zonelor</strong>
            <span>Liber, Aglomerat sau Foarte aglomerat, pe harta reală a stațiunii.</span>
            <SimBadge />
          </button>
          <button className="xcard" data-rv onClick={() => openMap()}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <path d="M6 36 C14 36 12 24 20 24 C28 24 26 10 38 10" />
              <circle cx="38" cy="10" r="3" />
            </svg>
            <strong>Standuri, meniuri și drumul pe alei</strong>
            <span>Atingi un stand: vezi ce are și în câte minute ajungi. Descrierile sunt demonstrative.</span>
          </button>
          <button className="xcard" data-rv onClick={() => go('oferte')}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <path d="M6 20 L22 6 L36 6 L36 20 L22 38 Z" />
              <circle cx="29" cy="15" r="2.5" />
            </svg>
            <strong>Oferte în zonele liniștite</strong>
            <span>Doar la standuri din zone libere. Niciodată în înghesuială.</span>
          </button>
          <button className="xcard" data-rv onClick={() => openMap('meet')}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <path d="M6 8 C16 12 20 20 22 36" />
              <path d="M38 8 C28 12 24 20 22 36" />
              <circle cx="22" cy="36" r="3" />
            </svg>
            <strong>Ne întâlnim?</strong>
            <span>Un loc liber între tine și prietenul tău, cu drumul pentru fiecare.</span>
          </button>
        </div>
      </section>

      <section className="sec">
        <div className="sec-head" data-rv>
          <p className="eyebrow">Descoperă NIBIRU</p>
          <h2 className="display h-sec">Alege o planetă.</h2>
          <p>Fiecare e un fel de loc din stațiune. Atinge una și harta îți arată doar locurile acelea.</p>
        </div>
        <div data-rv>
          <Orrery onPick={pickCat} />
        </div>
      </section>

      <section className="sec line" aria-label="Cum merge FLOW">
        <div className="sec-head line-head" data-rv>
          <p className="eyebrow">Cum merge</p>
          <h2 className="display h-sec">
            De la înghesuială <span className="wide">la loc.</span>
          </h2>
        </div>
        <div className="line-fig" data-rv style={{ '--u': u } as React.CSSProperties}>
          {LINE_MAP}
          <svg
            ref={over}
            className="line-over"
            viewBox="700 150 1230 1065"
            role="img"
            aria-label={`Drum pe alei de la Center Stage la Muzeul Planetelor, ${ROUTE.walkMin} minute`}
          >
            <path className="line-base" d={ROUTE_D} pathLength={1} />
            <path className="line-draw" d={ROUTE_D} pathLength={1} />
            <circle className="line-dest" cx={end[0]} cy={end[1]} r={9 * u} />
            <circle className="me-ring" cx={start[0]} cy={start[1]} r={9 * u} />
            <circle className="me-dot" cx={start[0]} cy={start[1]} r={4.5 * u} />
          </svg>
          <span className="map-note">EXEMPLU DE DRUM</span>
          <a className="line-osm" href={OSM} target="_blank" rel="noreferrer">
            © OpenStreetMap
          </a>
        </div>
        <ol className="line-steps">
          <li data-rv>
            <b>FLOW vede cât de plină e fiecare zonă.</b> În prototip, aglomerația e simulată.
          </li>
          <li data-rv>
            <b>Un om aprobă.</b> Nimic nu ajunge la tine înainte ca operatorul să aprobe mesajul.
          </li>
          <li data-rv>
            <b>Primești drumul.</b> Pe aleile reale, spre o zonă mai liberă. Aici: de la Center Stage la Muzeul
            Planetelor, {ROUTE.walkMin} minute.
          </li>
        </ol>
      </section>

      <footer className="sea">
        <svg viewBox="0 0 1600 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {WAVES.map((w) => (
            <polyline
              key={w.wl}
              className="wave"
              points={w.points}
              opacity={w.opacity}
              style={{ '--wl': `${w.wl}px`, animationDuration: `${w.duration}s` } as React.CSSProperties}
            />
          ))}
        </svg>
        <div className="sea-row">
          <button
            className="btn-sos"
            aria-label="Urgență: cerere de ajutor către operator"
            disabled={!!me.help}
            onClick={askHelp}
          >
            <Plus />
            <span>
              Urgență
              <small>cerere de ajutor către operator</small>
            </span>
          </button>
          <Link to="poveste" go={go}>
            Povestea FLOW
          </Link>
          <Link to="info" go={go}>
            Informații și siguranță
          </Link>
        </div>
        <p className="sea-note">
          <SimBadge /> Aglomerația e simulată. Descrierile și meniurile standurilor sunt demonstrative. Date hartă ©{' '}
          <a href={OSM} target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>
          .
        </p>
      </footer>
    </div>
  );
}
