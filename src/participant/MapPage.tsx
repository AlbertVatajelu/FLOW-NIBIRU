// Pagina Hartă, /p/harta (10c §4.2; textele: 12 §6.5).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VIBES, ZONES, zoneById } from '../../shared/fixture';
import type { PublicState, RouteView, ZoneId } from '../../shared/types';
import { venueInfo } from '../../shared/venueInfo';
import { AREAS, CATS, CAT_LABEL, CAT_SHORT, VENUES, type Cat } from '../../shared/world';
import { ResultsCard } from '../components/Cards';
import { FestivalMap, MapLegend } from '../components/FestivalMap';
import { StatusChip } from '../components/Status';
import { anchor, pathTo, type Participant } from './data';
import { DealCard } from './Deals';
import type { Sel } from './ParticipantApp';
import { Sheet } from './Sheet';

const sheetOpen = () => !!(history.state as { sheet?: boolean } | null)?.sheet;

// Ora + 30 de minute, HH:MM, cu trecere peste miezul nopții.
function plus30(clock: string): string {
  const m = (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) + 30) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// Mesajul aprobat, cu alternativa ta (vine doar după aprobare).
function RecCard({
  state,
  p,
  recRoute,
  setRecRoute,
}: {
  state: PublicState;
  p: Participant;
  recRoute: boolean;
  setRecRoute: (on: boolean) => void;
}) {
  const { rec, me } = state;
  const density = (id: ZoneId) => state.zones.find((z) => z.id === id)!.density;

  if (rec) {
    const o = rec.option;
    return (
      <section className="rec" aria-live="polite">
        <p className="org-message">
          <span className="eyebrow">Mesaj de la organizator</span>
          {state.message}
        </p>
        <div className="rec-main">
          <span className="eyebrow">Alternativa ta</span>
          <h2>{o.name}</h2>
          <p className="rec-meta">
            {zoneById(o.zoneId).name} · {o.time} <strong className="walk">{rec.route.walkMin} min de mers</strong>
          </p>
          {o.note && <p className="rec-note">{o.note}</p>}
        </div>
        <div className="actions">
          <button className="btn btn-primary" onClick={() => setRecRoute(!recRoute)}>
            {recRoute ? 'Ascunde traseul' : 'Vezi traseul'}
          </button>
          <button
            className="btn btn-secondary"
            onClick={async () => {
              await p.arrived('rec');
              setRecRoute(false);
            }}
          >
            Am ajuns
          </button>
        </div>
        <p className="rec-reason">
          {zoneById(me.zoneId).name} {density(me.zoneId)}% → {zoneById(o.zoneId).name} {density(o.zoneId)}%
          <small>Aglomerație simulată la ora {state.clock}</small>
        </p>
        <p className="rec-why">{rec.explanation}</p>
        <p className="muted small">{rec.source === 'ai' ? 'Explicație generată de AI' : 'Recomandare pe reguli'}</p>
      </section>
    );
  }
  if (state.noAlternative) {
    return (
      <section className="rec" aria-live="polite">
        <p className="org-message">
          <span className="eyebrow">Mesaj de la organizator</span>
          {state.message}
        </p>
        <p>Momentan nu există o alternativă liberă pentru vibe-ul tău.</p>
      </section>
    );
  }
  if (me.arrived) {
    return (
      <section className="rec rec-done">
        <h2>Ai ajuns la {me.arrived}</h2>
        <p className="muted">Mulțumim că ai ales o zonă mai liberă.</p>
      </section>
    );
  }
  return null;
}

// Candidații pentru „Ne întâlnim?”: zonele „Liber”, fără „Acces rapid”, întâi după maximul celor două drumuri,
// la egalitate după suma lor.
function meetPlaces(state: PublicState, friend: ZoneId) {
  return state.zones
    .filter((z) => z.status === 'liber' && !z.id.startsWith('gate'))
    .map((z) => ({
      zone: z,
      mine: pathTo(state.me.zoneId, anchor(z.id)),
      theirs: pathTo(friend, anchor(z.id)).walkMin,
    }))
    .sort(
      (a, b) =>
        Math.max(a.mine.walkMin, a.theirs) - Math.max(b.mine.walkMin, b.theirs) ||
        a.mine.walkMin + a.theirs - (b.mine.walkMin + b.theirs),
    );
}

export function MapPage({
  state,
  p,
  sel,
  setSel,
  cat,
  setCat,
  recRoute,
  setRecRoute,
  pickingVibe,
  setPickingVibe,
}: {
  state: PublicState;
  p: Participant;
  sel: Sel;
  setSel: (s: Sel) => void;
  cat: Cat | null;
  setCat: (c: Cat | null) => void;
  recRoute: boolean;
  setRecRoute: (on: boolean) => void;
  pickingVibe: boolean;
  setPickingVibe: (on: boolean) => void;
}) {
  const { me } = state;
  const emergency = !!state.emergency;
  const [pad, setPad] = useState(0);
  // Starea lui „Ne întâlnim?” stă în pagina Hartă, nu în ramă.
  const [friend, setFriend] = useState<ZoneId>('arena');
  const [meetIdx, setMeetIdx] = useState<number | null>(null);
  const [invited, setInvited] = useState(false);

  const clear = useCallback(() => {
    setSel(null);
    setMeetIdx(null);
    setInvited(false);
  }, [setSel]);

  // Înapoi închide întâi fișa și abia apoi pleacă de pe hartă.
  useEffect(() => {
    const onPop = () => {
      if (!sheetOpen()) clear();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [clear]);

  // Alegerea din pagina Hartă: adaugă o intrare „de fișă” în istoric, dacă nu există deja.
  const pick = (s: Exclude<Sel, null>) => {
    if (!sheetOpen()) history.pushState({ sheet: true }, '', location.href);
    if (s !== 'meet') setMeetIdx(null);
    setSel(s);
  };
  const close = () => {
    if (sheetOpen()) history.back();
    else clear();
  };

  const offerVisible = !!state.deal && (state.deal.canClaim || !!state.deal.claim);
  const places = useMemo(() => meetPlaces(state, friend), [state, friend]);
  const meeting = sel === 'meet' && !emergency;
  const spot = meeting && meetIdx !== null && places.length > 0 ? places[meetIdx % places.length] : null;
  const venue = typeof sel === 'number' ? VENUES[sel] : null;

  // Traseul desenat, în ordinea priorității.
  let route: RouteView | null = null;
  if (me.help) route = me.help.route;
  else if (venue) route = pathTo(me.zoneId, [venue.x, venue.y]);
  else if (sel === 'offer') route = state.deal?.route ?? null;
  else if (spot) route = spot.mine;
  else if (recRoute && state.rec) route = state.rec.route;

  // Cele 6 standuri cele mai apropiate în linie dreaptă de ancora zonei tale.
  const near = useMemo(() => {
    const [ax, ay] = anchor(me.zoneId);
    return VENUES.filter((v) => !cat || v.cat === cat)
      .map((v) => ({ v, d: Math.hypot(v.x - ax, v.y - ay) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map(({ v }) => ({ v, min: pathTo(me.zoneId, [v.x, v.y]).walkMin }));
  }, [me.zoneId, cat]);

  const showVibe = (!me.vibe || pickingVibe) && !me.help && !emergency;
  const myZone = state.zones.find((z) => z.id === me.zoneId)!;
  const info = venue ? venueInfo(venue) : null;

  return (
    <div className="map-stage">
      <div className="map-col">
        <FestivalMap
          zones={state.zones}
          me={me.zoneId}
          route={route}
          onVenue={pick}
          cat={cat}
          picked={venue ? venue.id : null}
          offer={offerVisible ? state.deal!.zoneId : null}
          onOffer={() => pick('offer')}
          friend={spot ? friend : null}
          pad={pad}
        />
        <div className="fchips" role="group" aria-label="Ce standuri apar pe hartă">
          <button className="fchip" aria-pressed={!cat} onClick={() => setCat(null)}>
            Toate
          </button>
          {offerVisible && (
            <button
              className="fchip fchip-offer"
              aria-pressed={sel === 'offer'}
              onClick={() => (sel === 'offer' ? close() : pick('offer'))}
            >
              Cu ofertă
            </button>
          )}
          {CATS.map((c) => (
            <button
              key={c}
              className="fchip"
              title={CAT_LABEL[c]}
              aria-pressed={cat === c}
              onClick={() => setCat(cat === c ? null : c)}
            >
              {CAT_SHORT[c]}
            </button>
          ))}
        </div>
      </div>

      {/* Cu o cerere de ajutor fișa dispare complet: harta arată doar drumul. */}
      {!me.help && (
        <Sheet
          label="Detalii"
          rest={sel !== null || state.rec || state.results ? 'mid' : 'peek'}
          resetKey={`${sel}|${!!state.rec}|${!!state.results}`}
          onClose={sel !== null ? close : undefined}
          onSettle={setPad}
        >
          {venue && info ? (
            <div className="place" aria-live="polite">
              <span className="eyebrow">{CAT_LABEL[venue.cat]}</span>
              <h2>{venue.name}</h2>
              <p className="rec-meta">
                {AREAS[venue.area].name} <strong className="walk">{route!.walkMin} min pe alei</strong>
              </p>
              <p>{info.desc}</p>
              {info.menu && (
                <>
                  <span className="eyebrow">Meniu</span>
                  <ul className="menu">
                    {info.menu.map(([item, lei]) => (
                      <li key={item}>
                        <span>{item}</span>
                        <span>{lei} lei</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="muted small">
                {info.menu
                  ? 'Descriere și meniu demonstrative, scrise pentru prototip. Drumul de pe hartă merge pe alei.'
                  : 'Descriere demonstrativă, scrisă pentru prototip. Drumul de pe hartă merge pe alei.'}
              </p>
            </div>
          ) : sel === 'offer' ? (
            <DealCard state={state} p={p} />
          ) : meeting ? (
            spot ? (
              <div className="meet" aria-live="polite">
                <span className="eyebrow eyebrow-friend">Loc de întâlnire · până la {plus30(state.clock)}</span>
                <h2>{zoneById(spot.zone.id).name}</h2>
                <p className="rec-meta">
                  <StatusChip status="liber" /> · {spot.zone.density}% acum
                </p>
                <dl className="times">
                  <div>
                    <dt>Tu, de la {zoneById(me.zoneId).name}</dt>
                    <dd>{spot.mine.walkMin} min</dd>
                  </div>
                  <div>
                    <dt>Prietenul, din {zoneById(friend).name}</dt>
                    <dd>{spot.theirs} min</dd>
                  </div>
                </dl>
                {invited && <p className="rec-note">Invitație trimisă (demonstrativ).</p>}
                <div className="actions">
                  <button className="btn btn-primary" disabled={invited} onClick={() => setInvited(true)}>
                    {invited ? 'Invitație trimisă' : 'Trimite invitația'}
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      setMeetIdx(meetIdx! + 1);
                      setInvited(false);
                    }}
                  >
                    Alt loc
                  </button>
                </div>
                <p className="muted small">
                  Prietenul vede doar locul și ora, după ce acceptă. Pozițiile voastre nu se trimit și nu se păstrează;
                  invitația dispare la {plus30(state.clock)}. Demonstrativ: zona prietenului e aleasă de tine, nu vine
                  de pe telefonul lui.
                </p>
              </div>
            ) : (
              <div className="meet">
                <h2>Ne întâlnim?</h2>
                <p className="muted small">Alegi unde e prietenul tău; FLOW propune un loc liber între voi.</p>
                <label className="pick-area">
                  Prietenul e în
                  <select value={friend} onChange={(e) => setFriend(e.target.value as ZoneId)}>
                    {ZONES.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </label>
                {meetIdx !== null && <p className="muted">Acum nu e nicio zonă liberă.</p>}
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setMeetIdx(0);
                    setInvited(false);
                  }}
                >
                  Propune un loc
                </button>
              </div>
            )
          ) : (
            <>
              {state.results && <ResultsCard results={state.results} />}
              {!emergency && <RecCard state={state} p={p} recRoute={recRoute} setRecRoute={setRecRoute} />}
              <p className="here">
                <span>
                  {state.phase === 'running' && !me.linked
                    ? 'Îți alegem un om din simulare…'
                    : <>Ești la <strong>{zoneById(me.zoneId).name}</strong> · {state.clock}</>}
                </span>
                <StatusChip status={myZone.status} />
              </p>
              {!emergency && (
                <>
                  <div className="actions">
                    <button className="btn btn-ghost" onClick={() => pick('meet')}>
                      Ne întâlnim?
                    </button>
                    <button className="btn btn-ghost" onClick={() => setPickingVibe(true)}>
                      Vibe: {VIBES.find((v) => v.id === me.vibe)?.label ?? 'alege'}
                    </button>
                  </div>
                  <h2 className="sheet-h">{cat ? CAT_LABEL[cat] : 'Standuri'} aproape de tine</h2>
                  <ul className="rows">
                    {near.map(({ v, min }) => (
                      <li key={v.id} className="row">
                        <button className="row-main" onClick={() => pick(v.id)}>
                          <strong>{v.name}</strong>
                          <span className="muted">
                            {CAT_LABEL[v.cat]} · {AREAS[v.area].name}
                          </span>
                        </button>
                        <span className="row-side">{min} min</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <MapLegend stands />
            </>
          )}
        </Sheet>
      )}

      {showVibe && (
        <div className="vibe-layer">
          <section className="vibe-sheet" role="dialog" aria-modal="true" aria-labelledby="vibe-h">
            <div className="sheet-body">
              <h2 id="vibe-h" className="sheet-title">
                Ce vibe cauți în seara asta?
              </h2>
              <div className="vibe-grid">
                {VIBES.map((v, i) => (
                  <button
                    key={v.id}
                    className={`vibe${me.vibe === v.id ? ' vibe-current' : ''}`}
                    autoFocus={i === 0}
                    onClick={async () => {
                      await p.setVibe(v.id);
                      setPickingVibe(false);
                    }}
                  >
                    <strong>{v.label}</strong>
                    <span>{v.hint}</span>
                  </button>
                ))}
              </div>
              <p className="muted small">
                Alternativele pe care le primești de la organizator țin cont de el. Îl poți schimba oricând.
              </p>
              {me.vibe && (
                <button className="btn btn-secondary" onClick={() => setPickingVibe(false)}>
                  Renunță
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
