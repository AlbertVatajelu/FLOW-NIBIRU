// Pagina Info, /p/info (10c §4.5; textele: 12 §6.7).
import { useMemo } from 'react';
import { VIBES, ZONES, zoneById } from '../../shared/fixture';
import { DAY, SCENARIOS, VENUES, clockOf } from '../../shared/world';
import { ENTRANCES } from '../../shared/mapReal';
import { HELP } from '../../shared/paths';
import type { PublicState } from '../../shared/types';
import { FestivalMap } from '../components/FestivalMap';
import { MapSwitch } from '../components/MapSwitch';
import { SimBadge } from '../components/Status';
import { pathTo } from './data';
import { Link, type Page } from './route';

const OSM = 'https://www.openstreetmap.org/copyright';

export function Info({
  state,
  go,
  askHelp,
  pickVibe,
}: {
  state: PublicState;
  go: (p: Page) => void;
  askHelp: () => void;
  pickVibe: () => void;
}) {
  const { me } = state;
  const vibe = VIBES.find((v) => v.id === me.vibe);
  // Punctele de ajutor, în ordinea minutelor pe alei din ancora zonei tale; se recalculează doar când te muți.
  const helpPoints = useMemo(
    () => HELP.map((h) => ({ ...h, minutes: pathTo(me.zoneId, h.at).walkMin })).sort((a, b) => a.minutes - b.minutes),
    [me.zoneId],
  );

  return (
    <div className="p-page p-narrow">
      <h1 className="display h-page">Informații și siguranță</h1>

      <section className="sos-card" aria-labelledby="sos-h">
        <h2 id="sos-h">Urgență</h2>
        <p>
          <strong>Ceri ajutor operatorului</strong> și vezi drumul spre cel mai apropiat punct de ajutor.
        </p>
        <button className="btn btn-danger" disabled={!!me.help} onClick={askHelp}>
          {me.help ? 'Cerere trimisă' : 'Cere ajutor'}
        </button>
        <p>
          Urgență gravă? <strong>Sună la 112.</strong>
        </p>
        <details>
          <summary>Cum funcționează</summary>
          <p>
            Operatorul primește zona în care ești. Cererea ajunge doar la el, niciodată la alți participanți, și merge
            oricând. Butonul nu este „Mod urgență”: acela e al organizatorului, care îți trimite el un mesaj când e
            cazul. În prototip, zona ta e simulată; nu citim poziția telefonului.
          </p>
        </details>
      </section>

      <section className="card">
        <h2>Puncte de ajutor</h2>
        <p className="muted small">NIBIRU, Costinești. De la {zoneById(me.zoneId).name}, pe alei:</p>
        <div className="info-map">
          <MapSwitch source={{ live: true }} phone>
            <FestivalMap zones={state.zones} me={me.zoneId} points={helpPoints} />
          </MapSwitch>
        </div>
        <ul className="rows">
          {helpPoints.map((h, i) => (
            <li key={h.name} className="row">
              <span className="row-main">
                <strong>{h.name}</strong>
                {i === 0 && <span className="muted">cel mai aproape de tine</span>}
              </span>
              <span className="row-side">{h.minutes} min</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Programul de azi</h2>
          <span className="tag">{SCENARIOS[state.scenario].date}</span>
        </div>
        <ul className="rows">
          {SCENARIOS[state.scenario].events.map((e) => (
            <li key={e.name} className="row">
              <span className="row-main">
                <strong>{e.name}</strong>
                <span className="muted">
                  {ZONES[VENUES.find((v) => v.name === e.venue)!.area].name}
                  {e.ticketShare !== undefined ? ' · cu bilet' : ''}
                </span>
              </span>
              <span className="row-side">
                {clockOf((e.start - DAY.start) / DAY.step)} – {clockOf((e.end - DAY.start) / DAY.step)}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted small">Programul publicat al zilei; scenele sunt puse pe locurile NIBIRU (ipoteză).</p>
      </section>

      <section className="card">
        <h2>Cum intri, te miști și ieși</h2>
        <ul className="rows">
          {ENTRANCES.map(({ name }) => (
            <li key={name} className="row">
              <span className="row-main">
                <strong>{name}</strong>
                <span className="muted">intrare, pe hartă</span>
              </span>
            </li>
          ))}
        </ul>
        <p>
          Prin stațiune, drumurile din aplicație merg pe aleile reale, socotite la aproximativ 75 de metri pe minut.
        </p>
        <p className="ph">
          <strong>De completat cu organizatorii</strong>
          Orarul porților, regulile de acces, brățara și punctele de top-up, pe unde se iese după concert.
        </p>
      </section>

      <section className="card">
        <h2>Contact organizator</h2>
        <p className="ph">
          <strong>De completat cu organizatorii</strong>
          Telefon, e-mail, obiecte pierdute.
        </p>
      </section>

      <section className="card">
        <h2>Despre tine și despre FLOW</h2>
        <p className="here">
          <span>
            Vibe: <strong>{vibe ? vibe.label : 'neales'}</strong>
          </span>
          <button className="btn btn-ghost btn-small" onClick={pickVibe}>
            {vibe ? 'Schimbă' : 'Alege'}
          </button>
        </p>
        <p className="muted small">
          <SimBadge /> Aglomerația din aplicație e simulată. Descrierile și meniurile standurilor sunt demonstrative.
          Harta: date ©{' '}
          <a href={OSM} target="_blank" rel="noreferrer">
            OpenStreetMap
          </a>
          .
        </p>
        <Link to="poveste" go={go} className="btn btn-secondary">
          Povestea FLOW
        </Link>
      </section>
    </div>
  );
}
