// Operatorul (`/ops`) și Utilizatorul (`/user`) din HUD, pe ziua și ora din ceasul comun (10a Partea B și C).
// Operatorul și telefonul arată ce vede FLOW (estimarea din senzori, dacă ziua o are); alertele sunt deja aprobate în model.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DayResult, SimConfig, SimRun } from '../../server/daysim';
import { ALERT_HORIZON, linear, nextHourBand } from '../../shared/forecast';
import { nearestHelp, walk, type Pt } from '../../shared/paths';
import { STATUS_LABEL, THRESHOLDS, approx, dealGate, fruinOf, nextStatus, redirectSummary } from '../../shared/rules';
import { SENSORS, SOURCE_IDS } from '../../shared/sensors';
import type { Status } from '../../shared/types';
import { venueInfo } from '../../shared/venueInfo';
import {
  SCENARIOS,
  AREAS,
  CAT_LABEL,
  DAY,
  DAYS,
  METERS_PER_UNIT,
  PERSONAS,
  STEPS,
  VENUES,
  WAIT,
  clockOf,
  dayOf,
  usableM2,
  venueWeight,
  type SimEventDef,
  type Venue,
} from '../../shared/world';
import { QrCard } from '../components/Cards';
import { MapSwitch } from '../components/MapSwitch';
import { ICONS, PhoneFrame, TabBar, type Tab } from '../components/Phone';
import { SimBadge, StatusChip } from '../components/Status';
import { Plus } from '../participant/ParticipantApp';
import { SimLegend, SimMap, anchorOf } from './SimMap';
import { alertExcess } from './labAlerts';

const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);
const lei = (v: number) => `${nf(v)} lei`;
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
const two = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`;

// Starea comună ținută în Hud (10a A2.4).
export interface Sos {
  area: number;
  at: string;
  help: string;
  ack: boolean;
}
export interface JackpotStop {
  day: number;
  at: number;
}

// ---- Ce vede FLOW (10a B1) ----

export const HOUR = 12;
export const truthAt = (d: DayResult, s: number) => d.areaSeries[s];
export const seenAt = (d: DayResult, s: number) => (d.est ? d.est.series[s].map((z) => z[0]) : d.areaSeries[s]);
export const densityAt = (d: DayResult, s: number, z: number) => (seenAt(d, s)[z] / AREAS[z].cap) * 100;

// Starea publicată: de la „Liber”, cu histerezisul aplicat pas cu pas pe densitatea nerotunjită.
export function statusesAt(d: DayResult, s: number, margin: number, counts = seenAt): Status[] {
  let st: Status[] = AREAS.map(() => 'liber');
  for (let t = 0; t <= s; t++) {
    const c = counts(d, t);
    st = st.map((prev, z) => nextStatus(prev, (c[z] / AREAS[z].cap) * 100, margin));
  }
  return st;
}

export const activeAlerts = (d: DayResult, s: number) => d.alerts.filter((a) => a.step <= s && s <= a.until);
export const alertsInHour = (d: DayResult, s: number) => d.alerts.filter((a) => a.step > s - HOUR && a.step <= s).length;

// Banda pe program pentru toți pașii zilei (seen, totalul exact de la porți, evenimentele, mix), cu pragul dat.
function bandOf(d: DayResult, events: SimEventDef[], mix: number[], limit: number) {
  const seen = d.areaSeries.map((_, t) => seenAt(d, t));
  return nextHourBand(seen, d.areaSeries.map(sum), events, mix, limit);
}

const venueByName = (name: string) => VENUES.find((v) => v.name === name)!;

// ---- Jackpot (10a B3.5) ----

export function jackpotAt(d: DayResult, s: number, cap: number) {
  const ps = d.prizeSeries ?? [];
  const given = ps[s] ?? 0;
  const rate = (given - (ps[Math.max(0, s - 6)] ?? 0)) / 30;
  const left = Math.max(0, cap - given);
  const end = rate > 0 ? s + Math.ceil(left / rate / 5) : Infinity;
  const until = left > 0 && end < STEPS ? clockOf(end) : left > 0 && rate > 0 ? 'închidere' : null;
  return { given, rate, left, until };
}
export const untilText = (u: string) => (u === 'închidere' ? 'până la închidere' : `până pe la ~${u}`);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// ---- Operatorul (10a B2–B3) ----

const PRIORITY: Record<Status, string> = {
  foarte: 'Prioritate 1',
  aglomerat: 'Prioritate 2',
  liber: 'Prioritate 3 · se liniștește',
};
const PHASES = ['Intrare', 'Circulație', 'Ieșire'];
const GATE_NAMES = ['Poarta Acces 1 · nord-vest', 'Poarta Acces 2 · sud-est'];
const GATE_IDS = ['gate_nv', 'gate_se'];

// Faza la fiecare pas: oamenii din stațiune față de acum 30 de minute (pe adevăr).
function phasesOf(d: DayResult): number[] {
  const present = d.areaSeries.map(sum);
  return present.map((p, t) => {
    const b = present[Math.max(0, t - 6)];
    const ch = b === 0 ? 1 : (p - b) / b;
    return ch > 0.02 ? 0 : ch < -0.02 ? 2 : 1;
  });
}

// Ultima perioadă continuă a fazei k până la pasul s.
function periodOf(ph: number[], s: number, k: number): string {
  let end = s;
  while (end >= 0 && ph[end] !== k) end--;
  if (end < 0) return '—';
  let start = end;
  while (start > 0 && ph[start - 1] === k) start--;
  return end === s ? `de la ${clockOf(start)}` : `${clockOf(start)}–${clockOf(end)}`;
}

const ago = (s: number) => (s < 120 ? `${s} s` : `${Math.round(s / 60)} min`);
const TREND = (slope: number) => (slope > 1 ? '↑ crește' : slope < -1 ? '↓ scade' : '→ stabil');

interface OpsProps {
  run: SimRun;
  day: number;
  step: number;
  sos: Sos | null;
  setSos: (s: Sos | null) => void;
  jackpotStop: JackpotStop | null;
  setJackpotStop: (j: JackpotStop | null) => void;
  dock: ReactNode; // bara de timp, comună cu „Comparație”
  liveHref: string | null; // demo-ul live, cu cheia de operator
}

type OpsTab = 'map' | 'zones' | 'next' | 'exit' | 'deals';

// Reluarea serii, pe „scenă”: harta e fundalul, zonele stau în stânga, alertele în dreapta, restul în taburi.
export function DayOps({ run, day, step, sos, setSos, jackpotStop, setJackpotStop, dock, liveHref }: OpsProps) {
  const d = run.days[day];
  const cfg = run.config;
  const pair = DAYS[day].scenario;
  const sc = SCENARIOS[pair];
  const withFlow = d.flow;
  const seen = seenAt(d, step);
  const status = useMemo(() => statusesAt(d, step, cfg.hysteresis), [d, step, cfg.hysteresis]);
  const band = useMemo(() => bandOf(d, sc.events, cfg.mix, 85), [d, sc, cfg.mix]);
  const phases = useMemo(() => phasesOf(d), [d]);
  const deals = d.dealsAt[step].filter((id) => status[VENUES[id].area] === 'liber');
  const [tab, setTab] = useState<OpsTab>('map');
  // Prognoza, ieșirea și ofertele există doar în seara cu FLOW.
  const tabs: [OpsTab, string][] = [
    ['map', 'Hartă'],
    ['zones', 'Zone, în detaliu'],
    ...(withFlow
      ? ([
          ['next', 'Prognoză'],
          ['exit', 'Ieșire'],
          ['deals', d.jackpot ? 'Jackpot' : 'Oferte'],
        ] as [OpsTab, string][])
      : []),
  ];
  const open = tabs.some(([id]) => id === tab) ? tab : 'map';

  return (
    <main className="fx-ops">
      {sos && (
        <section className="banner banner-emergency" role="alert">
          <h2>Cerere de ajutor · simulată</h2>
          <p>
            Un participant din <strong>{AREAS[sos.area].name}</strong> a cerut ajutor la {sos.at}. Cel mai apropiat punct
            de ajutor: {sos.help}. Zona lui e marcată cu roșu pe hartă.
          </p>
          {sos.ack ? (
            <p className="muted small">Cerere preluată. Participantul a fost anunțat.</p>
          ) : (
            <div className="actions">
              <button className="btn btn-danger" onClick={() => setSos({ ...sos, ack: true })}>
                Am preluat cererea
              </button>
            </div>
          )}
        </section>
      )}

      <div className="fx-stage">
        <div className="fx-stage-map">
          <MapSwitch source={{ run, day, step, estimate: true, alerts: true }} phone>
            <SimMap counts={seen} statuses={status} venues={d.venues} plain sos={sos ? sos.area : null} stage />
          </MapSwitch>
        </div>

        <header className="fx-subbar fx-glass">
          <div className="fx-seg" role="group" aria-label="Seara înregistrată sau demo-ul live">
            <button type="button" aria-pressed="true">
              Reluare
            </button>
            {liveHref && <a href={liveHref}>Live</a>}
          </div>
          <p className="fx-sub-t">
            <strong>{sc.title}</strong> · {sc.date} · {withFlow ? 'cu FLOW' : 'fără FLOW'}
          </p>
          <dl className="fx-stats">
            <Stat label="Oameni în stațiune" value={nf(sum(d.areaSeries[step]))} />
            <Stat label="Vânzări încasate" value={lei(d.revenueSeries[step])} />
            <Stat label="Vânzări pierdute la coadă" value={nf(d.lostSeries[step])} />
          </dl>
        </header>

        <aside className="fx-rail fx-rail-l fx-glass" aria-label="Zone">
          <ZonesCard d={d} cfg={cfg} step={step} status={status} compact />
          <SimLegend plain />
        </aside>

        <aside className="fx-rail fx-rail-r fx-glass" aria-label="Alerte">
          {withFlow ? (
            <AlertsCard d={d} cfg={cfg} step={step} status={status} />
          ) : (
            <div className="card">
              <h2>FLOW e oprit în seara asta</h2>
              <p>
                Operatorul nu primește alerte și nu poate trimite recomandări sau oferte. Pe hartă e ce se întâmplă în
                stațiune fără el.
              </p>
              <p className="muted small">Alege „Cu FLOW” în bara de sus ca să vezi aceeași seară cu alerte.</p>
            </div>
          )}
        </aside>

        <div className="fx-dock">
          {open !== 'map' && (
            <section className="fx-drawer fx-glass">
              {open === 'zones' && <ZonesCard d={d} cfg={cfg} step={step} status={status} />}
              {open === 'next' && <NextHour run={run} pair={pair} events={sc.events} band={band[step]} seen={seen} step={step} />}
              {open === 'exit' && (
                <ExitCard d={d} cfg={cfg} events={sc.events} wave={sc.exitWave?.event} seen={seen} step={step} phases={phases} />
              )}
              {open === 'deals' &&
                (d.jackpot ? (
                  <JackpotCard
                    d={d}
                    cfg={cfg}
                    day={day}
                    step={step}
                    stands={deals.length}
                    stop={jackpotStop}
                    setStop={setJackpotStop}
                  />
                ) : (
                  <div className="card">
                    <header className="card-head">
                      <h2>FLOW Deals</h2>
                      <span className="tag">{deals.length ? `${deals.length} standuri cu ofertă` : 'Nicio ofertă activă'}</span>
                    </header>
                    <p className="muted small">
                      O ofertă pornește doar la un stand dintr-o zonă liberă care are loc de clienți, cu număr limitat de
                      coduri. Reducere: {Math.round(cfg.discount * 100)}%.
                    </p>
                    <ul className="recs">
                      {deals.slice(0, 8).map((id) => (
                        <li key={id}>
                          <strong>{VENUES[id].name}</strong> · {AREAS[VENUES[id].area].name}
                        </li>
                      ))}
                      {deals.length > 8 && <li className="muted">și încă {deals.length - 8}</li>}
                    </ul>
                  </div>
                ))}
            </section>
          )}
          <div className="fx-seg fx-tabs fx-glass" role="group" aria-label="Ce se vede peste hartă">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={open === id} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {dock}
        </div>
      </div>
    </main>
  );
}

function NextHour({
  run,
  pair,
  events,
  band,
  seen,
  step,
}: {
  run: SimRun;
  pair: number;
  events: SimEventDef[];
  band: { zone: number; h: number }[];
  seen: number[];
  step: number;
}) {
  const now = DAY.start + step * DAY.step;
  const why = (z: number) => {
    const es = events.filter((e) => venueByName(e.venue).area === z && e.start > now - 30 && e.start <= now + 60);
    if (!es.length) return 'creșterea din ultimele 10 minute';
    return es
      .map(
        (e) =>
          `${e.name} ${e.start > now ? 'începe' : 'a început'} la ${hhmm(e.start)}${
            e.ticketShare != null ? ` (bilet pentru ${Math.round(e.ticketShare * 100)}% din public)` : ''
          }`,
      )
      .join('; ');
  };
  const fc = run.forecast[pair];
  const startRow = (prefix: string) => fc?.rows.find((r) => r.label.startsWith(prefix))?.mean ?? 0;
  return (
    <div className="card">
      <header className="card-head">
        <h2>Următoarea oră</h2>
        <span className="tag">prognoză pe program · SIMULAT</span>
      </header>
      {!band.length ? (
        <p className="muted">După program, nicio zonă nu trece de 85% în ora următoare.</p>
      ) : (
        <>
          <div className="band-axis" aria-hidden="true">
            <span className="now" />
            {[0, 3, 6, 9, 12].map((h) => (
              <span key={h} className="tick" style={{ left: `${(h / 12) * 100}%` }}>
                {clockOf(step + h)}
              </span>
            ))}
            {band.map((b, i) => (
              <span key={`d${b.zone}`}>
                <span className="dot" style={{ left: `${(b.h / 12) * 100}%` }} />
                <span className={i % 2 ? 'lbl lbl-up' : 'lbl'} style={{ left: `${(b.h / 12) * 100}%` }}>
                  {AREAS[b.zone].short}
                </span>
              </span>
            ))}
          </div>
          <ol className="band-list">
            {band.map((b) => (
              <li key={b.zone}>
                <span className="band-time">~{clockOf(step + b.h)}</span>
                <span>
                  <strong>{AREAS[b.zone].name}</strong> · {Math.round((seen[b.zone] / AREAS[b.zone].cap) * 100)}% acum
                </span>
                <span className="chip chip-foarte">trece de 85%</span>
                <span className="band-why">{why(b.zone)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="muted small">
        Ora poate greși cu ~5–10 minute.
        {fc &&
          ` Măsurat pe ziua fără FLOW, cu aceiași senzori: ${nf(Math.round(startRow('Banda, prognoza pe program: treceri')))}% din trecerile peste 85% apar aici cu 30–60 de minute înainte, dar doar ~${nf(Math.round(startRow('Banda, prognoza pe program: zone')))}% din zonele arătate trec de fapt.`}
        {' E o listă de „atenție”, nu o alertă. Prognoza folosește gusturile din model, deci în realitate ar ieși mai slab.'}
      </p>
    </div>
  );
}

function ExitCard({
  d,
  cfg,
  events,
  wave,
  seen,
  step,
  phases,
}: {
  d: DayResult;
  cfg: SimConfig;
  events: SimEventDef[];
  wave?: string;
  seen: number[];
  step: number;
  phases: number[];
}) {
  const now = DAY.start + step * DAY.step;
  const cap = d.exit.capPerMin;
  const queue = d.exit.queue[step];
  const ev = wave ? events.find((e) => e.name === wave) : undefined;
  let waveItem = null;
  if (ev && ev.end > now && ev.end <= now + 60) {
    const v = venueByName(ev.venue);
    const people = seen[v.area];
    const dists = GATE_IDS.map((id) => {
      const a = AREAS.find((x) => x.id === id)!;
      return Math.hypot(v.x - (a.x + a.w / 2), v.y - (a.y + a.h / 2));
    });
    const gate = dists[1] < dists[0] ? 2 : 1;
    waveItem = (
      <li>
        <span className="t">{hhmm(ev.end)}</span>
        <strong>Se termină {ev.name}</strong>
        <span className="why">
          În {AREAS[v.area].name} sunt ~{approx(people)} de oameni. Dacă {Math.round(cfg.exitShare * 100)}% pleacă
          (ipoteză), ~{approx(people * cfg.exitShare)} ies în 30 de minute, cei mai mulți pe Poarta Acces {gate}. FLOW le
          arată celor cu aplicația poarta mai rapidă.
        </span>
      </li>
    );
  }
  const cur = phases[step];
  return (
    <div className="card">
      <header className="card-head">
        <h2>Ieșirea</h2>
        <span className="tag">porți · SIMULAT</span>
      </header>
      <div className="phase" role="list" aria-label="Faza serii">
        {PHASES.map((name, k) => (
          <span key={name} role="listitem" className={k === cur ? 'on' : undefined} aria-current={k === cur ? 'step' : undefined}>
            {name}
            <small>{periodOf(phases, step, k)}</small>
          </span>
        ))}
      </div>
      <dl className="gates">
        {GATE_NAMES.map((name, g) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{queue[g] < 1 ? 'fără coadă' : `~${approx(queue[g])} · ~${Math.max(1, Math.round(queue[g] / cap))} min`}</dd>
          </div>
        ))}
      </dl>
      <h3>Urmează</h3>
      <ul className="next">
        {waveItem}
        <li>
          <span className="t">{clockOf(d.areaSeries.length)}</span>
          <strong>Închiderea</strong>
          <span className="why">Ies deodată toți cei rămași.</span>
        </li>
      </ul>
      <p className="muted small">
        Faza vine din câți oameni sunt în stațiune față de acum 30 de minute: peste +2% e intrare, sub −2% e ieșire. Coada
        de la porți se măsoară exact (camere la porți); capacitatea, ~{Math.round(cap)} de oameni pe minut pe poartă, e o
        ipoteză. „Mai stai 20–30 de minute” pornește doar dacă și la poarta cea mai liberă s-ar aștepta peste 10 minute.{' '}
        {Math.min(...queue) / cap > 10 ? 'Acum se aplică celor care pleacă.' : 'Acum nu e nevoie.'}
      </p>
    </div>
  );
}

function AlertsCard({ d, cfg, step, status }: { d: DayResult; cfg: SimConfig; step: number; status: Status[] }) {
  const active = activeAlerts(d, step)
    .map((a) => ({ a, dens: Math.round(densityAt(d, step, a.areaIndex)) }))
    .sort((x, y) => y.dens - x.dens);
  const past = new Map<number, string[]>();
  for (const a of d.alerts) {
    if (a.step > step) continue;
    if (!past.has(a.areaIndex)) past.set(a.areaIndex, []);
    past.get(a.areaIndex)!.push(a.at);
  }
  const groups = [...past.entries()].sort((x, y) => y[1].length - x[1].length);
  const excess = alertExcess(d, cfg);
  return (
    <div className={`card alert ${active.length ? 'alert-pending' : 'alert-none'}`}>
      <header className="card-head">
        <h2>Alerte</h2>
        <span className="tag">{active.length ? `${active.length} active acum` : 'Niciuna activă'}</span>
      </header>
      {active.map(({ a, dens }) => (
        <p key={a.step * 100 + a.areaIndex} className="alert-row">
          <span className="tag">{PRIORITY[status[a.areaIndex]]}</span>
          <strong>
            {a.area} · {dens}%
          </strong>
          <span className="muted small">
            {a.etaMin == null ? '' : a.etaMin === 0 ? 'era peste 85% · ' : `prognoza: peste 85% în ~${a.etaMin} min · `}
            aprobată la {a.at}, activă până la {clockOf(a.until)}
          </span>
          <span className="alert-plan">{redirectSummary(a.plan, cfg.redirectTarget, (id) => AREAS[id].short)}</span>
          {a.reachable !== undefined && a.planRate !== undefined && (
            <span className="muted small">
              trimitem la {nf(a.notified)} din {nf(a.reachable)} disponibili (cu aplicația, liberi, în zonă) · acceptare
              estimată ~{Math.round(a.planRate * 100)}%, din răspunsuri · simulat
            </span>
          )}
          {a.avoided?.map((z) => (
            <span key={z.areaIndex} className="muted small">
              {AREAS[z.areaIndex].name} exclusă: prognoză 30 min {z.fc30}% · simulat
            </span>
          ))}
        </p>
      ))}
      {!groups.length ? (
        <p className="muted">Nicio alertă până la ora asta.</p>
      ) : (
        <>
          <h3>Până acum, pe zone</h3>
          <ul className="log">
            {groups.map(([z, times]) => (
              <li key={z}>
                <strong>
                  {AREAS[z].name} ×{times.length}
                </strong>{' '}
                <span className="muted">{times.join(', ')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {excess && (
        <>
          <h3>Excesul în zona alertei, în cele 30 de minute de după</h3>
          <ul className="log">
            {d.alerts.map((a, ix) => {
              const e = excess.get(ix);
              if (!e || a.step > step) return null;
              return (
                <li key={ix}>
                  <strong>
                    {a.at} · {a.area}
                  </strong>{' '}
                  <span className="muted">
                    cu alertă {nf(e.with)} / fără alertă {nf(e.without)} persoane-minut peste 85%
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="muted small">
            Aceeași zi, rulată o dată cu alerta și o dată fără ea (lipsește doar acea alertă). Simulat · festival, sămânța
            2027.
          </p>
        </>
      )}
      <p className="muted small">În ultima oră: {alertsInHour(d, step)} alerte.</p>
      {cfg.targetAvoidForecast && (
        <p className="muted small">
          Ținte evitate de prognoză azi: {d.alerts.filter((a) => a.step <= step).reduce((t, a) => t + (a.avoided?.length ?? 0), 0)}{' '}
          (zone care, după prognoza la 30 de minute, trec de 60%) · simulat
        </p>
      )}
      <p className="muted small">
        Starea zonelor o văd toți cei cu FLOW; sugestia de a pleca ajunge doar la câți trebuie, socotind că o urmează{' '}
        {Math.round(cfg.followRate * 100)}% (ipoteză). În simularea pe zile, operatorul aprobă fiecare alertă după{' '}
        {cfg.operatorDelayMin} minute. Aprobarea manuală se vede în demo-ul live („Live”, lângă „Reluare”).
      </p>
    </div>
  );
}

function JackpotCard({
  d,
  cfg,
  day,
  step,
  stands,
  stop,
  setStop,
}: {
  d: DayResult;
  cfg: SimConfig;
  day: number;
  step: number;
  stands: number;
  stop: JackpotStop | null;
  setStop: (j: JackpotStop | null) => void;
}) {
  const off = !!stop && stop.day === day && step >= stop.at;
  const cap = cfg.prizesPerDay;
  const { given, rate, left, until } = jackpotAt(d, step, cap);
  return (
    <div className="card">
      <header className="card-head">
        <h2>Jackpot</h2>
        <span className="tag">
          {off ? `oprit la ${clockOf(stop!.at)}` : stands ? `${stands} standuri acum` : 'niciun stand acum'}
        </span>
      </header>
      <div className="meter" role="img" aria-label={`${nf(given)} din ${nf(cap)} de premii date`}>
        <span style={{ width: `${cap > 0 ? Math.min(100, (given / cap) * 100) : 0}%` }} />
      </div>
      <p>
        <strong>{nf(given)}</strong> din {nf(cap)} de premii date.{' '}
        {left === 0
          ? 'Premiile de azi s-au terminat.'
          : rate > 0
            ? `La ritmul de acum (~${nf(Math.round(rate))} pe minut) ajung ${untilText(until!)}.`
            : 'Acum nu se dau premii: nicio zonă liberă cu loc la standuri.'}
      </p>
      <button className="btn btn-secondary" onClick={() => setStop(off ? null : { day, at: step })}>
        {off ? 'Repornește Jackpot' : 'Oprește Jackpot'}
      </button>
      <p className="muted small">
        Doar la standuri din zone libere, cu număr limitat de participări pe stand; niciodată în zone „Foarte aglomerat”
        sau în modul urgență. Premiile le plătește sponsorul (~{cfg.prizeCost} lei în medie, ipoteză). În simulare,
        „Oprește” ascunde Jackpot din telefon de la ora aleasă; nu refacem calculul zilei.
      </p>
    </div>
  );
}

export function SourcesCard({ cfg }: { cfg: SimConfig }) {
  const k = cfg.sensorNoise;
  const q = Math.min(SENSORS.aplicatie.sample, cfg.adoption);
  const pctOf = (v: number) => `${Math.round(v * 100)}%`;
  const pm = (v: number) => (v === 0 ? 'exactă' : `±${pctOf(v)}`);
  const appAt = (n: number) => pctOf(k * Math.sqrt((1 - q) / (q * n)));
  const zoneNames = (ids: string[]) => ids.map((id) => AREAS.find((a) => a.id === id)!.name).join(', ');
  const rfid = SENSORS.rfid.zones;
  const rows: [string, string, string, number, boolean][] = [
    ['Porți de acces', 'Intrări și ieșiri la cele două porți; diferența lor este totalul din stațiune.', 'exactă', SENSORS.porti.ageSec, false],
    [
      'Camere',
      `Oameni numărați chiar în cameră; din ea pleacă doar numărul. ${zoneNames(SENSORS.camere.zones)}.`,
      pm(SENSORS.camere.rel * k),
      SENSORS.camere.ageSec,
      false,
    ],
    [
      'Wi-Fi',
      `Telefoane detectate în zonă, ~${Math.round(SENSORS.wifi.factor * 10)} din 10 oameni. Factorul se reglează din totalul de la porți.`,
      k !== 0 ? `±${pctOf(SENSORS.wifi.rel * k)}, plus ±${pctOf(SENSORS.wifi.fixed * k)} fix pe zonă` : 'exactă',
      SENSORS.wifi.ageSec,
      false,
    ],
    [
      'Aplicația FLOW',
      `Zona celor care au acceptat (${pctOf(q)} din public). Dă proporția pe zone, nu totalul. E sursa cea mai precisă, dar doar dacă eșantionul seamănă cu restul publicului; în realitate cei cu aplicația sunt chiar cei pe care FLOW îi mută.`,
      q === 0 ? 'oprită: nimeni nu are aplicația' : k !== 0 ? `~${appAt(5000)} la 5.000 de oameni, ~${appAt(150)} la 150` : 'exactă',
      SENSORS.aplicatie.ageSec,
      q === 0,
    ],
    [
      'Case cashless',
      'Plățile cu brățara, în zonele cu standuri. Nu le folosim când standurile sunt pline: atunci nu mai cresc cu oamenii.',
      pm(SENSORS.case.rel),
      SENSORS.case.ageSec,
      false,
    ],
    [
      'Porți RFID',
      rfid.length
        ? `Intrări și ieșiri în ${zoneNames(rfid)}.`
        : 'Intrări și ieșiri într-o zonă mare (Arena, Central Stage). Opționale, oprite acum.',
      'exactă',
      SENSORS.rfid.ageSec,
      !rfid.length,
    ],
  ];
  return (
    <div className="card">
      <header className="card-head">
        <h2>Surse de date</h2>
        <SimBadge text="SIMULAT" />
      </header>
      <p>
        FLOW nu vede oamenii direct. Totalul din stațiune vine exact de la porți; câți sunt în fiecare zonă se estimează
        din celelalte surse, combinate.
      </p>
      <table className="zones sources">
        <thead>
          <tr>
            <th>Sursă</th>
            <th>Ce măsoară</th>
            <th>Precizie</th>
            <th className="num">Întârziere</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, what, prec, age, off]) => (
            <tr key={name} className={off ? 'off' : undefined}>
              <td>{name}</td>
              <td>{what}</td>
              <td>{prec}</td>
              <td className="num">{ago(age)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        Cum se combină: fiecare sursă cântărește după cât de precisă e, estimarea se netezește de la un pas la altul, iar
        suma pe zone este adusă la totalul de la porți. Toate preciziile și întârzierile sunt ipoteze de prototip, nu
        măsurători pe echipamente reale{k !== 1 ? `; zgomotul senzorilor este ×${nf(k)} față de ele` : ''}.
      </p>
    </div>
  );
}

function ZonesCard({
  d,
  cfg,
  step,
  status,
  compact,
}: {
  d: DayResult;
  cfg: SimConfig;
  step: number;
  status: Status[];
  compact?: boolean; // șina de pe scenă: patru coloane, restul rămân în „Zone, în detaliu”
}) {
  const seen = seenAt(d, step);
  const rows = AREAS.map((a, i) => {
    const now = densityAt(d, step, i);
    const prev = densityAt(d, Math.max(0, step - 1), i);
    const prev2 = densityAt(d, Math.max(0, step - 2), i);
    const e = d.est?.series[step][i];
    let src = '';
    if (e) {
      const ids = SOURCE_IDS.filter((_, b) => e[3] & (1 << b));
      src = `${ids.map((id) => SENSORS[id].label).join(', ')} · acum ${ago(Math.max(...ids.map((id) => SENSORS[id].ageSec)))}`;
    }
    const perM2 = seen[i] / usableM2(a.id);
    return {
      i,
      a,
      people: seen[i],
      now: Math.round(now),
      trend: TREND(now - prev),
      in15: Math.round(linear(now, prev2, ALERT_HORIZON)),
      range: e ? `${approx(e[1])}–${approx(e[2])}` : '',
      src,
      perM2: `${nf(Math.round(perM2 * 10) / 10)} · ${fruinOf(perM2)}`,
    };
  }).sort((x, y) => y.now - x.now);
  if (compact) {
    return (
      <div className="card">
        <header className="card-head">
          <h2>Zone</h2>
          {d.flow && <span className="tag">{d.est ? 'estimare din senzori' : 'adevărul modelului'}</span>}
        </header>
        <table className="zones zones-compact">
          <thead>
            <tr>
              <th>Zonă</th>
              <th className="num">Oameni</th>
              <th className="num">Acum</th>
              <th className="num">În 15 min</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.a.id}>
                <td>
                  <StatusChip status={status[r.i]} bare /> {r.a.name}
                </td>
                <td className="num">{d.est ? `~${approx(r.people)}` : nf(r.people)}</td>
                <td className="num">{r.now}%</td>
                <td className={`num${r.in15 >= 85 ? ' num-over' : ''}`}>{r.in15}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="card">
      <header className="card-head">
        <h2>Zone</h2>
        {d.flow && <span className="tag">{d.est ? 'estimare din senzori' : 'adevărul modelului'}</span>}
      </header>
      <table className="zones">
        <thead>
          <tr>
            <th>Zonă</th>
            <th>Stare</th>
            <th className="num">Oameni</th>
            <th className="num">Acum</th>
            <th className="num">Oameni/m²</th>
            <th>Tendință</th>
            <th className="num">În 15 min</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.a.id}>
              <td>
                {r.a.name}
                {d.est && <span className="zone-src">{r.src}</span>}
              </td>
              <td>
                <StatusChip status={status[r.i]} />
              </td>
              <td className="num">
                {d.est ? (
                  <>
                    ~{approx(r.people)}
                    <span className="range">{r.range}</span>
                  </>
                ) : (
                  nf(r.people)
                )}
              </td>
              <td className="num">{r.now}%</td>
              <td className="num">{r.perM2}</td>
              <td>{r.trend}</td>
              <td className={`num${r.in15 >= 85 ? ' num-over' : ''}`}>{r.in15}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        {d.est && 'Oamenii sunt estimați: „~” este estimarea, dedesubt intervalul în care e adevărul cu 95% probabilitate. '}
        {cfg.hysteresis > 0 &&
          `O zonă devine „Aglomerat” la 60% și revine la „Liber” abia sub ${60 - cfg.hysteresis}%. `}
        Capacitățile și pragurile sunt ipoteze de simulare, nu limite reale. Oameni/m²: pe suprafața reală a zonei
        (OpenStreetMap), cu nivelul Fruin pentru zone de mers, de la A (liber) la F (blocat); doar afișare, FLOW decide tot
        pe procente.
      </p>
    </div>
  );
}

// ---- Utilizatorul (10a Partea C) ----

const MEET_STEPS = 6;
const minutes = (len: number) => Math.max(1, Math.ceil((len * METERS_PER_UNIT) / 75));
const waitText = (m: number) => (m > WAIT.maxMin ? `peste ${WAIT.maxMin} min` : `~${m} min`);

type PhoneTab = 'map' | 'deals' | 'program';

interface UserProps {
  run: SimRun;
  day: number;
  step: number;
  sos: Sos | null;
  setSos: (s: Sos | null) => void;
  jackpotStop: JackpotStop | null;
  setDay: (d: number) => void;
}

export function DayUser({ run, day, step, sos, setSos, jackpotStop, setDay }: UserProps) {
  const d = run.days[day];
  const cfg = run.config;
  const pair = DAYS[day].scenario;
  const sc = SCENARIOS[pair];
  const withFlow = d.flow;

  const [who, setWho] = useState(0);
  const [where, setWhere] = useState(() => AREAS.findIndex((a) => a.id === 'center'));
  const [tab, setTab] = useState<PhoneTab>('map');
  const [target, setTarget] = useState<number | null>(null);
  const [claimed, setClaimed] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [friend, setFriend] = useState(() => AREAS.findIndex((a) => a.id === 'arena'));
  const [meet, setMeet] = useState<number | null>(null);
  const [invited, setInvited] = useState(false);

  const seen = seenAt(d, step);
  const status = useMemo(() => statusesAt(d, step, cfg.hysteresis), [d, step, cfg.hysteresis]);
  const fills = useMemo(() => bandOf(d, sc.events, cfg.mix, THRESHOLDS.aglomerat), [d, sc, cfg.mix]);
  const persona = PERSONAS[who];
  const alertHere = activeAlerts(d, step).some((a) => a.areaIndex === where);
  const density = (z: number) => Math.round((seen[z] / AREAS[z].cap) * 100);
  const min = DAY.start + step * DAY.step;
  const crowded = status[where] !== 'liber' || alertHere;

  // Drumurile (10a C2): de pe aleea zonei omului; minutele cu segmentul final până la țintă.
  const from = useMemo(() => anchorOf(where), [where]);
  const walks = useMemo(() => new Map<number, number>(), [where]);
  const routeTo = (to: Pt) => {
    const w = walk(from, to);
    const last = w.points[w.points.length - 1];
    return { points: [...w.points, to], length: w.length + Math.hypot(to[0] - last[0], to[1] - last[1]) };
  };
  const walkTo = (v: Venue) => {
    if (!walks.has(v.id)) walks.set(v.id, minutes(routeTo([v.x, v.y]).length));
    return walks.get(v.id)!;
  };
  const help = useMemo(() => nearestHelp(from), [from]);

  const goTo = (z: number) => {
    setWhere(z);
    setTarget(null);
    if (sos) setSos({ ...sos, area: z, help: nearestHelp(anchorOf(z)).name });
  };
  const sendSos = () => {
    setSos({ area: where, at: clockOf(step), help: help.name, ack: false });
    setAsking(false);
    setTarget(null);
    setTab('map');
  };
  const showOnMap = (id: number) => {
    setTarget(id);
    setTab('map');
  };
  const toggle = (id: number) => setTarget(target === id ? null : id);

  // Alegerea locurilor (10a C6): din zone libere, pe gust, aproape.
  const rank = (ids: number[], n: number) =>
    ids
      .filter((id) => status[VENUES[id].area] === 'liber' && !(crowded && VENUES[id].area === where))
      .map((id) => {
        const v = VENUES[id];
        const w = venueWeight(persona, v, sc.events, min);
        return { id, w, score: Math.log(w) - Math.hypot(v.x - from[0], v.y - from[1]) / 600 };
      })
      .filter((x) => x.w > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, n)
      .map((x) => x.id);
  const needsTicket = (v: Venue) =>
    sc.events.some((e) => e.venue === v.name && e.ticketShare != null && min >= e.start - 30 && min < e.end);
  const places = withFlow ? rank(VENUES.map((v) => v.id), 3) : [];

  // Cozile (10a C7).
  const waitOf = (id: number): number | null => {
    if (!d.waits) return null;
    const k = d.waits.venues.indexOf(id);
    return k < 0 ? null : d.waits.series[step][k];
  };
  const food = withFlow
    ? VENUES.filter((v) => v.cat === 'food' && status[v.area] !== 'foarte').map((v) => ({
        v,
        walk: walkTo(v),
        wait: waitOf(v.id) ?? 0,
      }))
    : [];
  const fastest = [...food].sort((a, b) => a.walk + a.wait - (b.walk + b.wait)).slice(0, 3);
  const nearestFood = food.reduce<(typeof food)[number] | null>(
    (best, f) => (!best || f.walk < best.walk || (f.walk === best.walk && f.wait < best.wait) ? f : best),
    null,
  );
  const slowNearest =
    nearestFood &&
    fastest.length &&
    !fastest.includes(nearestFood) &&
    nearestFood.walk + nearestFood.wait >= fastest[0].walk + fastest[0].wait + 3
      ? nearestFood
      : null;

  // „Ne întâlnim?” (10a C8).
  const fillsSoon = new Set(fills[step].filter((f) => f.h <= MEET_STEPS).map((f) => f.zone));
  const meetWalks = useMemo(() => {
    if (meet === null) return null;
    const mine = anchorOf(where);
    const theirs = anchorOf(friend);
    return AREAS.map((_, z) => ({
      z,
      me: minutes(walk(mine, anchorOf(z)).length),
      fr: minutes(walk(theirs, anchorOf(z)).length),
    }));
  }, [meet === null, where, friend]); // eslint-disable-line react-hooks/exhaustive-deps
  let meetSpot: { z: number; me: number; fr: number } | null = null;
  let skipped: { z: number; me: number; fr: number } | null = null;
  if (meet !== null && meetWalks) {
    const open = meetWalks.filter(({ z }) => status[z] === 'liber' && !AREAS[z].id.startsWith('gate'));
    const spots = open
      .filter((o) => !fillsSoon.has(o.z))
      .sort((a, b) => Math.max(a.me, a.fr) - Math.max(b.me, b.fr) || a.me + a.fr - (b.me + b.fr));
    meetSpot = spots.length ? spots[meet % spots.length] : null;
    const closest = open.reduce<(typeof open)[number] | null>((best, o) => (!best || o.me < best.me ? o : best), null);
    skipped = meetSpot && closest && fillsSoon.has(closest.z) ? closest : null;
  }
  const skippedWhy = (z: number) => {
    const e = sc.events.find((x) => venueByName(x.venue).area === z && x.start > min && x.start <= min + 60);
    return e ? `acolo începe ${e.name} la ${hhmm(e.start)} și se aglomerează` : 'după prognoză, se aglomerează în următoarea jumătate de oră';
  };

  // Ofertele (10a C9.1).
  const seesDeals = withFlow && dealGate('active', 'liber', status[where], false).ok;
  const deals = seesDeals ? rank(d.dealsAt[step].filter((id) => status[VENUES[id].area] === 'liber'), 5) : [];
  const jackpotOff = !!jackpotStop && jackpotStop.day === day && step >= jackpotStop.at;
  const jp = jackpotAt(d, step, cfg.prizesPerDay);

  // Programul (10a C9.2).
  const program = sc.events.filter((e) => !e.name.includes('ipoteză')).sort((a, b) => a.start - b.start);

  const route = sos
    ? help.points
    : target !== null
      ? routeTo([VENUES[target].x, VENUES[target].y]).points
      : meetSpot
        ? walk(from, anchorOf(meetSpot.z)).points
        : null;

  // Harta, fișa și mesajele de urgență stau sus: derularea sare sus când se schimbă.
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [target, asking, sos, tab]);

  const tabs: Tab<PhoneTab>[] = [
    { id: 'map', label: 'Hartă', icon: 'map' },
    { id: 'deals', label: 'Oferte', icon: 'deals', dot: deals.length > 0 },
    { id: 'program', label: 'Program', icon: 'program' },
  ];
  const sameWithFlow = (
    <button className="btn btn-primary" onClick={() => setDay(dayOf(pair, true))}>
      Vezi aceeași seară cu FLOW
    </button>
  );
  const dealMeta = (v: Venue) => (
    <span className="muted">
      {AREAS[v.area].name} {density(v.area)}% · {walkTo(v)} min
    </span>
  );
  const tv = target !== null ? VENUES[target] : null;
  const info = tv ? venueInfo(tv) : null;
  const tWait = tv ? waitOf(tv.id) : null;

  return (
    <main className="user-day">
      <section className="card user-controls">
        <h2>Cine ține telefonul</h2>
        <p className="muted small">
          Alege personalitatea și zona în care se află. Ziua și ora vin din ceasul de sus; ecranul telefonului se schimbă
          odată cu ele.
        </p>
        <span className="eyebrow">Personalitate</span>
        <div className="pick">
          {PERSONAS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === who ? 'active' : undefined}
              aria-pressed={i === who}
              title={p.about}
              onClick={() => setWho(i)}
            >
              {p.name}
            </button>
          ))}
        </div>
        <p className="muted small">{persona.about}</p>
        <label className="pick-area">
          <span className="eyebrow">Unde se află</span>
          <select value={where} onChange={(e) => goTo(Number(e.target.value))}>
            {AREAS.map((a, i) => (
              <option key={a.id} value={i}>
                {a.name} · {STATUS_LABEL[status[i]]}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          Ecranul este refăcut din regulile FLOW pentru omul ales. Nu este înregistrarea unei persoane din simulare.
        </p>
      </section>

      <PhoneFrame clock={clockOf(step)}>
        <div className="app">
          <header className="app-bar">
            <h1 className="wordmark">FLOW</h1>
            <SimBadge text="SIMULAT" />
            <button className="btn-sos" disabled={!!sos} onClick={() => setAsking(true)}>
              <Plus />
              Urgență
            </button>
          </header>
          <p className="app-where">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              <path d={ICONS.map} />
            </svg>
            <strong>{AREAS[where].name}</strong>
            {withFlow && (
              <>
                <StatusChip status={status[where]} />
                <span className="muted">{density(where)}%</span>
              </>
            )}
          </p>

          <div className="app-content" ref={content}>
            {asking && !sos && (
              <section className="banner banner-emergency" role="alertdialog" aria-label="Cerere de ajutor">
                <h2>Ai nevoie de ajutor?</h2>
                <p>
                  Trimitem operatorului zona în care ești ({AREAS[where].name}) și îți arătăm drumul spre cel mai apropiat
                  punct de ajutor. Pentru o urgență gravă sună la 112.
                </p>
                <div className="actions">
                  <button className="btn btn-danger" onClick={sendSos}>
                    Trimite cererea
                  </button>
                  <button className="btn btn-secondary" onClick={() => setAsking(false)}>
                    Renunță
                  </button>
                </div>
              </section>
            )}
            {sos && (
              <section className="banner banner-emergency" role="alert">
                <h2>Cerere de ajutor trimisă · {sos.at}</h2>
                <p>
                  {sos.ack ? (
                    <>
                      Operatorul a preluat cererea și știe că ești în <strong>{AREAS[sos.area].name}</strong>.
                    </>
                  ) : (
                    <>
                      Operatorul a primit zona ta: <strong>{AREAS[sos.area].name}</strong>.
                    </>
                  )}{' '}
                  Mergi la <strong>{sos.help}</strong>, la {minutes(help.length)} min pe alei: drumul e pe hartă. Pentru o
                  urgență gravă sună la 112.
                </p>
                <p className="muted small">Demonstrativ: locația este zona simulată, nu poziția reală a telefonului.</p>
                <button className="btn btn-secondary" onClick={() => setSos(null)}>
                  Anulează cererea
                </button>
              </section>
            )}

            {tab === 'map' && withFlow && crowded && !sos && (
              <p className="org-message">
                <span className="eyebrow">Mesaj de la organizator</span>
                {AREAS[where].name} se aglomerează ({density(where)}%). Ai locuri libere la câteva minute de mers.
              </p>
            )}
            <div hidden={tab !== 'map'}>
              <MapSwitch source={{ run, day, step, estimate: true }} phone off={!withFlow}>
                <SimMap
                  counts={seen}
                  statuses={status}
                  venues={d.venues}
                  me={where}
                  route={route}
                  blind={!withFlow}
                  onVenue={showOnMap}
                />
              </MapSwitch>
            </div>

            {tab === 'map' && tv && info && !sos && (
              <section className="app-card place" aria-live="polite">
                <span className="eyebrow">{CAT_LABEL[tv.cat]}</span>
                <h2>{tv.name}</h2>
                <p className="rec-meta">
                  {AREAS[tv.area].name} {withFlow && <StatusChip status={status[tv.area]} />} · {walkTo(tv)} min pe alei
                </p>
                {tWait !== null && (
                  <p className="waitline">
                    <span className="muted">La coadă acum</span>
                    <strong className={tWait > 5 ? 'wait-slow' : undefined}>{waitText(tWait)}</strong>
                  </p>
                )}
                <p>{info.desc}</p>
                {needsTicket(tv) && <p className="rec-note">Necesită bilet</p>}
                {info.menu && (
                  <>
                    <span className="eyebrow">Meniu</span>
                    <ul className="menu">
                      {info.menu.map(([item, price]) => (
                        <li key={item}>
                          <span>{item}</span>
                          <span>{price} lei</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="muted small">
                  Descriere{info.menu ? ' și meniu' : ''} demonstrative, scrise pentru prototip. Drumul de pe hartă merge pe
                  alei.
                  {tWait !== null && ' Coada e estimată din cât vinde standul față de cât poate servi; SIMULAT.'}
                </p>
                <div className="actions">
                  <button className="btn btn-primary" onClick={() => goTo(tv.area)}>
                    Am ajuns
                  </button>
                  <button className="btn btn-secondary" onClick={() => setTarget(null)}>
                    Închide
                  </button>
                </div>
              </section>
            )}

            {tab === 'map' && !withFlow && (
              <section className="app-card">
                <h2>În seara asta FLOW e oprit</h2>
                <p className="muted">
                  Vezi harta, standurile și programul, dar nu afli cât de pline sunt zonele decât când ajungi și nu primești
                  alternative sau oferte.
                </p>
                {sameWithFlow}
              </section>
            )}

            {tab === 'map' && withFlow && (
              <>
                <section className="app-card">
                  {!meetSpot ? (
                    <>
                      <h2>Ne întâlnim?</h2>
                      <p className="muted small">Alegi unde e prietenul tău; FLOW propune un loc liber între voi.</p>
                      <label className="pick-area small">
                        <span>Prietenul e în</span>
                        <select value={friend} onChange={(e) => setFriend(Number(e.target.value))}>
                          {AREAS.map((a, i) => (
                            <option key={a.id} value={i}>
                              {a.name} · {STATUS_LABEL[status[i]]}
                            </option>
                          ))}
                        </select>
                      </label>
                      {meet !== null && (
                        <p className="muted">
                          Acum nu e nicio zonă liberă care să rămână liberă în următoarea jumătate de oră.
                        </p>
                      )}
                      <button
                        className="btn btn-primary"
                        onClick={() => {
                          setMeet(0);
                          setInvited(false);
                          setTarget(null);
                        }}
                      >
                        Propune un loc
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="eyebrow">Loc de întâlnire · până la {clockOf(step + MEET_STEPS)}</span>
                      <p className="meet-big">{AREAS[meetSpot.z].name}</p>
                      <p className="rec-meta">
                        <StatusChip status="liber" /> · {density(meetSpot.z)}% · rămâne liber, după prognoză
                      </p>
                      <dl className="times">
                        <div>
                          <dt>Tu, de la {AREAS[where].name}</dt>
                          <dd>{meetSpot.me} min</dd>
                        </div>
                        <div>
                          <dt>Prietenul, din {AREAS[friend].name}</dt>
                          <dd>{meetSpot.fr} min</dd>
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
                            setMeet(meet! + 1);
                            setInvited(false);
                          }}
                        >
                          Alt loc
                        </button>
                        <button
                          className="btn btn-secondary"
                          onClick={() => {
                            setMeet(null);
                            setInvited(false);
                          }}
                        >
                          Anulează
                        </button>
                      </div>
                      {skipped && (
                        <p className="muted small">
                          {AREAS[skipped.z].name} e mai aproape de tine ({skipped.me} min), dar {skippedWhy(skipped.z)}.
                        </p>
                      )}
                      <p className="muted small">
                        Prietenul vede doar locul și ora, după ce acceptă. Pozițiile voastre nu se trimit și nu se păstrează;
                        invitația dispare la {clockOf(step + MEET_STEPS)}. Demonstrativ: zona prietenului e aleasă de tine,
                        nu vine de pe telefonul lui.
                      </p>
                    </>
                  )}
                </section>

                {fastest.length > 0 && (
                  <section className="app-card">
                    <h2>Cel mai rapid loc pentru mâncare acum</h2>
                    <ul className="rows">
                      {fastest.map((f) => (
                        <li key={f.v.id} className={target === f.v.id ? 'row selected' : 'row'}>
                          <button className="row-main" aria-pressed={target === f.v.id} onClick={() => toggle(f.v.id)}>
                            <strong>{f.v.name}</strong>
                            <span className="muted">
                              {CAT_LABEL[f.v.cat]} · {AREAS[f.v.area].name}
                            </span>
                          </button>
                          <span className="row-side">
                            ~{f.walk + Math.min(f.wait, WAIT.maxMin)} min
                            <small>
                              {f.walk} mers · {f.wait > WAIT.maxMin ? `peste ${WAIT.maxMin}` : f.wait} coadă
                            </small>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="muted small">
                      {slowNearest && (
                        <>
                          Cel mai aproape e <strong>{slowNearest.v.name}</strong> ({slowNearest.walk} min de mers), dar
                          acolo stai acum <span className="wait-slow">{waitText(slowNearest.wait)} la coadă</span>.{' '}
                        </>
                      )}
                      Minutele de coadă sunt estimate din plățile la stand; SIMULAT.
                    </p>
                  </section>
                )}

                <section className="app-card">
                  <h2>{crowded ? 'Alternative libere pentru tine' : 'În apropiere, pe gustul tău'}</h2>
                  {!places.length ? (
                    <p className="muted">Momentan nu există un loc liber pe gustul tău.</p>
                  ) : (
                    <ul className="rows">
                      {places.map((id) => {
                        const v = VENUES[id];
                        return (
                          <li key={id} className={target === id ? 'row selected' : 'row'}>
                            <button className="row-main" aria-pressed={target === id} onClick={() => toggle(id)}>
                              <strong>{v.name}</strong>
                              <span className="muted">
                                {CAT_LABEL[v.cat]} · {AREAS[v.area].name} {density(v.area)}%
                              </span>
                              {needsTicket(v) && <span className="rec-note">Necesită bilet</span>}
                            </button>
                            <span className="row-side">{walkTo(v)} min</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="muted small">
                    Atinge un loc din listă sau un punct de pe hartă ca să vezi drumul, descrierea și meniul. Aglomerație
                    simulată la ora {clockOf(step)}; punctele care se mișcă nu sunt persoane reale.
                  </p>
                </section>
              </>
            )}

            {tab === 'deals' && (
              <section className="app-card">
                <h2>{d.jackpot ? 'Jackpot' : 'Oferte'}</h2>
                {!withFlow ? (
                  <>
                    <p className="muted">Ofertele apar doar când FLOW e pornit.</p>
                    {sameWithFlow}
                  </>
                ) : !seesDeals ? (
                  <p className="banner banner-warn">Ești într-o zonă foarte aglomerată. Aici nu afișăm oferte.</p>
                ) : d.jackpot ? (
                  jackpotOff ? (
                    <p className="muted">Organizatorul a oprit Jackpot la {clockOf(jackpotStop!.at)}.</p>
                  ) : (
                    <>
                      <p className="muted small">
                        Cumperi ceva de la un stand de mai jos și învârți roata: merch, puncte sau acces prioritar, de la
                        sponsor. Plătești prețul întreg.
                      </p>
                      <div className="meter" aria-hidden="true">
                        <span style={{ width: `${cfg.prizesPerDay > 0 ? (jp.left / cfg.prizesPerDay) * 100 : 0}%` }} />
                      </div>
                      <p className="small">
                        {jp.left === 0 ? (
                          'Premiile de azi s-au terminat.'
                        ) : (
                          <>
                            Mai sunt <strong>~{approx(jp.left)} de premii</strong> azi.
                            {jp.rate > 0 && ` La ritmul de acum ajung ${untilText(jp.until!)}.`}
                          </>
                        )}
                      </p>
                      {!deals.length ? (
                        <p className="muted">Niciun stand cu Jackpot acum. Încearcă o oră mai liniștită.</p>
                      ) : (
                        <ul className="rows">
                          {deals.map((id) => {
                            const v = VENUES[id];
                            return (
                              <li key={id} className="row deal-row">
                                <span className="jp">JACKPOT</span>
                                <div className="row-main">
                                  <strong>{v.name}</strong>
                                  {dealMeta(v)}
                                </div>
                                {claimed === id ? (
                                  <div className="row-actions column">
                                    <QrCard value={`FLOW-JACKPOT:${id}`} caption={`JACKPOT-${1000 + id}`} size={132} />
                                    <span className="muted small">
                                      Cod demonstrativ: îl arăți la casă după ce cumperi și învârți roata.
                                    </span>
                                    <button className="btn btn-secondary btn-small" onClick={() => showOnMap(id)}>
                                      Arată pe hartă
                                    </button>
                                  </div>
                                ) : (
                                  <div className="row-actions">
                                    <button className="btn btn-secondary btn-small" onClick={() => showOnMap(id)}>
                                      Pe hartă
                                    </button>
                                    <button className="btn btn-primary btn-small" onClick={() => setClaimed(id)}>
                                      Joacă
                                    </button>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <p className="muted small">
                        Jackpot apare doar la standuri din zone libere care mai au loc de clienți și dispare când zona se
                        aglomerează. SIMULAT.
                      </p>
                    </>
                  )
                ) : !deals.length ? (
                  <p className="muted">
                    Nicio ofertă acum. O ofertă pornește doar la un stand dintr-o zonă liberă care mai are loc de clienți, iar
                    la ora de vârf nu e niciunul. Încearcă o oră mai liniștită.
                  </p>
                ) : (
                  <ul className="rows">
                    {deals.map((id) => {
                      const v = VENUES[id];
                      return (
                        <li key={id} className="row deal-row">
                          <span className="deal-pct">−{Math.round(cfg.discount * 100)}%</span>
                          <div className="row-main">
                            <strong>{v.name}</strong>
                            {dealMeta(v)}
                          </div>
                          {claimed === id ? (
                            <div className="row-actions column">
                              <QrCard value={`FLOW-DEMO:${id}`} caption={`FLOW-${1000 + id}`} size={132} />
                              <span className="muted small">Cod demonstrativ, nelegat de numărul limitat de coduri din model.</span>
                              <button className="btn btn-secondary btn-small" onClick={() => showOnMap(id)}>
                                Arată pe hartă
                              </button>
                            </div>
                          ) : (
                            <div className="row-actions">
                              <button className="btn btn-secondary btn-small" onClick={() => showOnMap(id)}>
                                Pe hartă
                              </button>
                              <button className="btn btn-primary btn-small" onClick={() => setClaimed(id)}>
                                Revendică
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {tab === 'program' && (
              <section className="app-card">
                <h2>Programul serii</h2>
                <ul className="rows">
                  {program.map((e) => {
                    const v = venueByName(e.venue);
                    const side =
                      min >= e.end ? 's-a terminat' : min >= e.start ? 'acum' : e.start - min <= 90 ? `în ${e.start - min} min` : `la ${hhmm(e.start)}`;
                    return (
                      <li key={e.name} className="row">
                        <button className="row-main" onClick={() => showOnMap(v.id)}>
                          <strong>{e.name}</strong>
                          <span className="muted">
                            {e.venue} · {hhmm(e.start)}–{hhmm(e.end)}
                          </span>
                          {withFlow && (
                            <span>
                              <StatusChip status={status[v.area]} /> <span className="muted">{density(v.area)}%</span>
                            </span>
                          )}
                        </button>
                        <span className="row-side">{side}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="muted small">Program publicat pe nibiru.net. Atinge un eveniment ca să-l vezi pe hartă.</p>
              </section>
            )}
          </div>
          <TabBar tabs={tabs} current={tab} onPick={setTab} />
        </div>
      </PhoneFrame>
    </main>
  );
}
