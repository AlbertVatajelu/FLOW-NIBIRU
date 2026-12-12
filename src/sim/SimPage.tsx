// Secțiunea Simulare (`/`): zilele, Configurarea și rapoartele zilei alese (10a A3–A4).
import { useState, type FormEvent } from 'react';
import type { DayResult, SimConfig, SimRun, Spread } from '../../server/daysim';
import { AREAS, COMMERCE, DAYS, ALL_SCENARIOS, PERSONAS, VENUES, dayOf } from '../../shared/world';
import { SimBadge } from '../components/Status';
import { alertsInHour, statusesAt, truthAt } from './DayViews';
import { BalkChannelsCard, ModesCard, ValidatedCard } from './LabCards';
import { alertExcess } from './labAlerts';
import { SimLegend, SimMap } from './SimMap';

const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);
const lei = (v: number) => `${nf(v)} lei`;
const signedPct = (v: number) => `${v > 0 ? '+' : ''}${nf(v)}%`;
const plus = (v: number) => (v > 0 ? '+' : '');
const pctOf = (a: number, b: number) => (a <= 0 ? 0 : Math.round(((b - a) / a) * 100 * 10) / 10);

export interface SimStatus {
  busy: boolean;
  runId: number;
  defaults: SimConfig;
  livePort: number;
  static?: boolean;
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note ? <span className="muted small">{note}</span> : null}
    </div>
  );
}

const flowText = (flow: boolean) => (flow ? 'cu FLOW' : 'fără FLOW');
const foarteOf = (d: DayResult) => d.areas.reduce((t, a) => t + a.minFoarte, 0);

interface Props {
  status: SimStatus | null;
  run: SimRun | null;
  runId: number;
  day: number;
  setDay: (d: number) => void;
  step: number;
  notice: string | null;
  startRun: (cfg: SimConfig) => void;
}

export function SimPage({ status, run, runId, day, setDay, step, notice, startRun }: Props) {
  return (
    <main className="sim">
      <aside className="sim-side">
        <section className="card">
          <header className="card-head">
            <h2>Zilele simulate</h2>
            {status?.busy && <span className="tag">Se calculează…</span>}
          </header>
          <p className="muted small">
            4 scenarii, fiecare rulat de două ori pe același public: zilele 1–3 fără FLOW, zilele 4–6 cu FLOW, iar seara cu
            headliner (plecarea după concert) în zilele 7 (fără FLOW) și 8 (cu FLOW).
          </p>
          <ol className="days">
            {DAYS.map((x, i) => {
              const sc = ALL_SCENARIOS[x.scenario];
              const d = run?.days[i];
              return (
                <li key={i}>
                  <button className={i === day ? 'day active' : 'day'} aria-pressed={i === day} onClick={() => setDay(i)}>
                    <span className="eyebrow">
                      Ziua {i + 1} · {flowText(x.flow)}
                    </span>
                    <strong>{sc.title}</strong>
                    <span className="muted small">{sc.date}</span>
                    {d && (
                      <span className="small">
                        {nf(foarteOf(d))} min foarte aglomerat · {lei(d.kpi.revenue)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
        {status && (
          <ConfigCard key={runId} initial={run ? run.config : status.defaults} busy={status.busy} onRun={startRun} />
        )}
        {notice && (
          <p className="banner banner-warn" role="status">
            {notice}
          </p>
        )}
      </aside>
      <section className="sim-main">
        {!run ? (
          <div className="card">
            <h2>Se calculează cele {DAYS.length} zile…</h2>
            <p className="muted">Prima rulare durează câteva secunde: 100.000 de oameni simulați în fiecare zi.</p>
          </div>
        ) : (
          <DayView run={run} day={day} step={step} />
        )}
      </section>
    </main>
  );
}

function DayView({ run, day, step }: { run: SimRun; day: number; step: number }) {
  const d = run.days[day];
  const pair = DAYS[day].scenario;
  return (
    <>
      <header className="card sim-head">
        <div>
          <span className="eyebrow">
            Ziua {day + 1} · {d.scenario.date} · {nf(d.people)} oameni
          </span>
          <h2>
            {d.scenario.title} · {flowText(d.flow)}
          </h2>
          <p className="muted">{d.scenario.about}</p>
        </div>
        <SimBadge text="REZULTATE SIMULATE" />
      </header>
      <div className="card">
        <SimMap
          counts={truthAt(d, step)}
          statuses={statusesAt(d, step, run.config.hysteresis, truthAt)}
          venues={d.venues}
        />
        <SimLegend />
      </div>
      {d.flow && <CompareCard run={run} d={d} pair={pair} />}
      {d.flow && d.scenario.id === 'festival' && <BalkChannelsCard />}
      {d.flow && <ModesCard scenario={d.scenario.id} />}
      {d.flow && <ValidatedCard />}
      {d.est && run.precision && <PrecisionCard run={run} pair={pair} />}
      {d.dosing && run.dosing && <DosingCard run={run} d={d} pair={pair} />}
      {run.forecast && <LeadCard run={run} pair={pair} />}
      {run.exit && <ExitReport run={run} d={d} pair={pair} />}
      {run.offers && <OffersCard run={run} pair={pair} />}
      <Report d={d} />
      {d.realism && <RealismCard d={d} />}
      {d.byStyle && <StylesCard d={d} />}
      <Assumptions run={run} />
    </>
  );
}

// Antetul unui card cu media pe rulări: „media pe N …”, „o rulare; se calculează încă …” sau „o rulare”.
const runsTag = (runs: number, planned: number, many: string) =>
  runs > 1 ? many : planned > 1 ? `o rulare; se calculează încă ${planned - 1}` : 'o rulare';

function CompareCard({ run, d, pair }: { run: SimRun; d: DayResult; pair: number }) {
  const base = run.days[dayOf(pair, false)];
  const [B, F] = [base.kpi, d.kpi];
  const cmp = run.compare[pair];
  const spread = run.spread[pair];
  const planned = run.config.runs;
  const de = cmp.dealsEffect;
  const crowd = pctOf(B.crowdedPersonMin, F.crowdedPersonMin);
  const rows = AREAS.map((a, i) => ({ a, without: base.areas[i].minFoarte, with: d.areas[i].minFoarte })).filter(
    (r) => r.without || r.with,
  );
  return (
    <div className="card">
      <h2>Față de aceeași zi fără FLOW</h2>
      <dl className="stats">
        <Kpi
          label="Vânzări încasate"
          value={`${plus(cmp.salesDeltaPct)}${cmp.salesDeltaPct}%`}
          note={`${lei(B.revenue)} → ${lei(F.revenue)}`}
        />
        <Kpi
          label="Efectul ofertelor"
          value={`${plus(de.revenuePct)}${de.revenuePct}%`}
          note={`${plus(de.revenueDelta)}${lei(de.revenueDelta)} față de FLOW fără oferte`}
        />
        <Kpi label="Oferte folosite" value={nf(de.redeemed)} note={`reduceri acordate: ${lei(de.discountCost)}`} />
        <Kpi label="Vânzări fără reducere" value={signedPct(pctOf(B.gross, F.gross))} note={`${lei(B.gross)} → ${lei(F.gross)}`} />
        <Kpi
          label="Tranzacții"
          value={signedPct(pctOf(B.transactions, F.transactions))}
          note={`${nf(B.transactions)} → ${nf(F.transactions)}`}
        />
        <Kpi label="Timp în zone foarte aglomerate" value={signedPct(crowd)} note="minute-persoană" />
      </dl>
      <p className="muted small">
        {F.revenue < B.revenue
          ? `Costul siguranței: ${lei(B.revenue - F.revenue)} pe seară (din care reduceri ${lei(F.discountCost)}), pentru ${signedPct(crowd)} timp petrecut în zone foarte aglomerate.`
          : `Vânzări ${lei(F.revenue - B.revenue)} în plus pe seară, cu ${signedPct(crowd)} timp petrecut în zone foarte aglomerate.`}
      </p>
      <p className="chain">
        <span>
          Fără FLOW <strong>{lei(cmp.chain.without)}</strong>
        </span>
        <span>
          → cu FLOW, fără oferte <strong>{lei(cmp.chain.flowNoDeals)}</strong> ({plus(cmp.chain.steeringPct)}
          {cmp.chain.steeringPct}%)
        </span>
        <span>
          → cu FLOW și oferte <strong>{lei(cmp.chain.flow)}</strong>
        </span>
      </p>
      <p className="muted small">
        Redirecționarea oamenilor schimbă vânzările cu {cmp.chain.steeringPct}%; ofertele adaugă apoi {de.revenuePct}%, după
        scăderea reducerilor. „Efectul ofertelor” este măsurat (aceeași zi cu și fără oferte) și depinde de ipoteza că o
        ofertă crește șansa de a cumpăra.
      </p>
      <h3>
        {spread.runs > 1
          ? `Cât ține rezultatul de hazard: ${spread.runs} rulări cu zaruri diferite`
          : planned > 1
            ? `O singură rulare deocamdată; se calculează încă ${planned - 1}`
            : 'O singură rulare: fără interval'}
      </h3>
      {spread.runs > 1 && (
        <table className="zones">
          <thead>
            <tr>
              <th>Cu FLOW față de fără FLOW</th>
              <th className="num">Medie</th>
              <th className="num">Cel mai mic</th>
              <th className="num">Cel mai mare</th>
            </tr>
          </thead>
          <tbody>
            {spread.rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="num">
                  <strong>{signedPct(r.mean)}</strong>
                </td>
                <td className="num">{signedPct(r.min)}</td>
                <td className="num">{signedPct(r.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Minute „Foarte aglomerat” pe zonă</h3>
      <table className="zones">
        <thead>
          <tr>
            <th>Zonă</th>
            <th className="num">Fără FLOW</th>
            <th className="num">Cu FLOW</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.a.id}>
              <td>{r.a.name}</td>
              <td className="num">{r.without}</td>
              <td className={r.with > r.without ? 'num num-over' : 'num'}>{r.with}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="plusminus">
        <div>
          <h3>Plusuri</h3>
          <CompareList items={cmp.plus} />
        </div>
        <div>
          <h3>Minusuri</h3>
          <CompareList items={cmp.minus} />
        </div>
      </div>
      <div className="plusminus">
        <div>
          <h3>Au câștigat cel mai mult</h3>
          <ul className="recs">
            {cmp.winners.map((w) => (
              <li key={w.name}>
                {w.name}: <strong>+{lei(w.delta)}</strong>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Au pierdut cel mai mult</h3>
          <ul className="recs">
            {cmp.losers.map((w) => (
              <li key={w.name}>
                {w.name}: <strong>{lei(w.delta)}</strong>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function CompareList({ items }: { items: SimRun['compare'][number]['plus'] }) {
  if (!items.length) return <p className="muted">Niciunul în această zi.</p>;
  return (
    <ul className="cmp">
      {items.map((x) => (
        <li key={x.label}>
          <strong>{x.label}</strong>
          <span>
            {x.without} → {x.with}
          </span>
          <span className="muted small">{x.delta}</span>
        </li>
      ))}
    </ul>
  );
}

// Valoarea unui rând, după eticheta exactă.
const rowOf = (s: Spread, label: string) => s.rows.find((r) => r.label === label)?.mean ?? 0;

function PrecisionCard({ run, pair }: { run: SimRun; pair: number }) {
  const p = run.precision![pair];
  const [err, cov, fals, missed, truth] = p.rows;
  const range = (r: Spread['rows'][number], unit = '') =>
    p.runs > 1 ? `${nf(r.min)}–${nf(r.max)}${unit}` : 'o singură rulare';
  return (
    <div className="card">
      <header className="card-head">
        <h2>Precizia estimării</h2>
        <span className="tag">{runsTag(p.runs, run.config.runs, `media pe ${p.runs} rulări (min–max)`)}</span>
      </header>
      <dl className="stats">
        <Kpi label="Eroare medie pe zonă" value={`${nf(err.mean)}%`} note={range(err, '%')} />
        <Kpi label="Adevărul în interval" value={`${nf(cov.mean)}%`} note={`${range(cov, '%')} · ținta e 95%`} />
        <Kpi label="Alerte false" value={nf(fals.mean)} note={range(fals)} />
        <Kpi label="Alerte ratate" value={nf(missed.mean)} note={`${range(missed)}, din ${nf(truth.mean)} pe adevăr`} />
      </dl>
      <p className="muted small">
        Comparat cu adevărul modelului în aceleași momente. O alertă e „falsă” dacă adevărul nu ar fi dat alertă în aceeași
        zonă la ±10 minute, „ratată” invers. Eroarea se socotește doar când zona are cel puțin 10% din capacitate.{' '}
        {cov.mean < 95 && 'Intervalul prinde adevărul ceva mai rar decât 95%, deci e puțin prea optimist. '}
        Cea mai mare parte din precizie vine din eșantionul aplicației, presupus reprezentativ: dacă nu e, eroarea reală e
        mai mare decât arată aici.
      </p>
    </div>
  );
}

function DosingCard({ run, d, pair }: { run: SimRun; d: DayResult; pair: number }) {
  const x = d.dosing!;
  const p = run.dosing[pair];
  const c = run.config;
  const [needed, , capped, perAlert, , moved, revenue] = p.rows;
  const avg = (text: string) => (p.runs > 1 ? `medie pe ${p.runs} rulări: ${text}` : '');
  const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
  const n = d.alerts.length;
  // PACHET §5: fără „zona sub țintă” (nu spune ce a făcut alerta); excesul cu / fără alertă, unde există ramificarea.
  const ex = [...(alertExcess(d, c)?.values() ?? [])];
  const exWith = ex.reduce((s, e) => s + e.with, 0);
  const exWithout = ex.reduce((s, e) => s + e.without, 0);
  return (
    <div className="card">
      <header className="card-head">
        <h2>Câți oameni am anunțat</h2>
        <span className="tag">ținta: sub {c.redirectTarget}% în 15 minute</span>
      </header>
      <dl className="stats">
        {ex.length > 0 && (
          <Kpi
            label="Exces evitat de o alertă, în 30 min"
            value={nf(Math.round((exWithout - exWith) / ex.length))}
            note={`persoane-minut peste 85% în zona ei, medie pe ${ex.length} alerte (${nf(exWith)} cu alertă, ${nf(exWithout)} fără) · simulat`}
          />
        )}
        <Kpi
          label="Anunțați"
          value={nf(x.notified)}
          note={join(
            x.needed ? `~${nf(Math.round(x.notified / x.needed))} pe alertă` : 'nicio alertă cu ceva de mutat',
            avg(`${nf(Math.round(perAlert.mean))} pe alertă`),
          )}
        />
        <Kpi
          label="Au plecat după sugestie"
          value={nf(x.moved)}
          note={join(`din ${nf(x.followers)} care au acceptat-o`, avg(nf(Math.round(moved.mean))))}
        />
        <Kpi
          label="Alerte plafonate"
          value={nf(x.capped)}
          note={join('prea puțini cu aplicația în zonă sau puțin loc liber în jur', avg(nf(capped.mean)))}
        />
        <Kpi label="Vânzări din sugestii" value={lei(x.pushRevenue)} note={avg(lei(Math.round(revenue.mean)))} />
      </dl>
      <p className="muted small">
        {n - x.needed} din {n} alerte nu aveau nimic de mutat când le-a aprobat operatorul: prognoza coborâse deja sub{' '}
        {c.redirectTarget}%. Nu arătăm câte alerte au „atins ținta”: în laborator, cu aceeași zi rulată fără alertă, zona
        ajungea sub țintă oricum în 62–71% din cazuri, deci cifra nu spune ce a făcut alerta.{' '}
        {ex.length > 0
          ? 'Excesul evitat compară, pentru fiecare alertă cu ceva de mutat, aceeași zi rulată cu ea și fără ea.'
          : 'Excesul cu / fără alertă e calculat doar pentru festival, sămânța 2027, 100.000 de oameni.'}{' '}
        În model urmează sugestia tot{' '}
        {Math.round(c.followRate * 100)}% din cei anunțați, cât a presupus și planul, deci rezultatul arată doar ce lipsește
        din plan: prea puțini cu aplicația, oameni care continuă să vină și erorile estimării. „Vânzări din sugestii” sunt
        cumpărăturile celor care au urmat-o, la locul spre care au plecat.{' '}
        {needed.mean > 0 && `Media pe rulări: ${nf(needed.mean)} alerte cu ceva de mutat pe zi.`}
      </p>
    </div>
  );
}

const LEAD_SUFFIX = ': avans mediu, min';

function LeadCard({ run, pair }: { run: SimRun; pair: number }) {
  const p = run.forecast[pair];
  const row = (label: string) => rowOf(p, label);
  const crossings = row('Treceri peste 85%, pe adevăr');
  const rules = p.rows.filter((r) => r.label.endsWith(LEAD_SUFFIX)).map((r) => r.label.slice(0, -LEAD_SUFFIX.length));
  const kinds: [string, string, boolean][] = [
    ['Liniară', 'liniară', false],
    ['Pe program (banda)', 'pe program', true],
  ];
  return (
    <div className="card">
      <header className="card-head">
        <h2>Avansul alertelor</h2>
        <span className="tag">{runsTag(p.runs, run.config.runs, `media pe ${p.runs} rulări · ziua fără FLOW`)}</span>
      </header>
      <table className="zones lead-table">
        <thead>
          <tr>
            <th>Regula de alertă</th>
            <th className="num">Avans mediu</th>
            <th className="num">Treceri ratate</th>
            <th className="num">Alerte false pe zi</th>
            <th className="num">Alerte pe zi</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r} className={r.includes('folosită') ? 'used' : undefined}>
              <td>{r}</td>
              <td className="num">{nf(row(r + LEAD_SUFFIX))} min</td>
              <td className="num">
                {nf(row(`${r}: treceri ratate`))} din {nf(crossings)}
              </td>
              <td className="num">{nf(row(`${r}: alerte false`))}</td>
              <td className="num">{nf(row(`${r}: alerte`))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="zones lead-table">
        <thead>
          <tr>
            <th>Prognoza</th>
            <th className="num">Eroare la 15 min</th>
            <th className="num">la 30 min</th>
            <th className="num">la 60 min</th>
            <th className="num">Banda: treceri prinse cu 30–60 min înainte</th>
            <th className="num">Banda: zone arătate care trec</th>
            <th className="num">Ora greșită cu</th>
          </tr>
        </thead>
        <tbody>
          {kinds.map(([name, k, used]) => (
            <tr key={k} className={used ? 'used' : undefined}>
              <td>{name}</td>
              {[15, 30, 60].map((m) => (
                <td key={m} className="num">
                  {nf(row(`Eroarea prognozei ${k} la ${m} min, %`))}%
                </td>
              ))}
              <td className="num">{nf(row(`Banda, prognoza ${k}: treceri arătate cu 30–60 min înainte, %`))}%</td>
              <td className="num">{nf(row(`Banda, prognoza ${k}: zone arătate care au trecut, %`))}%</td>
              <td className="num">~{nf(row(`Banda, prognoza ${k}: eroarea orei estimate, min`))} min</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        Măsurat pe ziua fără FLOW, cu aceiași senzori, pentru că e singura zi în care alerta nu schimbă ce urmează. Avansul:
        de la momentul în care operatorul vede alerta până când zona trece de 85% pe adevăr; participanții o primesc după
        încă 5 minute, la aprobare. Se numără doar alertele după care zona trece de 85% în cel mult 30 de minute; celelalte
        sunt „false”. O trecere e „ratată” dacă nu a avut nicio alertă în cele 30 de minute dinainte. La 20 de minute, unele
        alerte veneau prea devreme: se numărau false, iar pauza de 45 de minute o oprea pe următoarea. De aceea 15 minute dau
        mai puține alerte false și mai puține treceri ratate, cu aproape același avans (ales după măsurare, verificat pe alte
        5 rulări). Prognoza pe program folosește gusturile din model, deci în realitate ar ieși mai slab.
      </p>
    </div>
  );
}

function ExitReport({ run, d, pair }: { run: SimRun; d: DayResult; pair: number }) {
  const p = run.exit[pair];
  const c = run.config;
  const pairOf = (name: string, unit?: string) => {
    const get = (w: string) => rowOf(p, `${name}, ${w}${unit ? `, ${unit}` : ''}`);
    const fix = (v: number) => (unit === 'min' ? v : Math.round(v));
    return [fix(get('fără FLOW')), fix(get('cu FLOW'))];
  };
  const change = (a: number, b: number) =>
    a > 0 && b !== a ? ` (${signedPct(Math.round(((b - a) / a) * 1000) / 10)})` : '';
  const [qa, qb] = pairOf('Vârful cozii');
  const [wa, wb] = pairOf('Așteptarea maximă', 'min');
  const [ma, mb] = pairOf('Minute-persoană la coadă');
  const [sa, sb] = pairOf('Vânzări în ora de după headliner', 'lei');
  return (
    <div className="card">
      <header className="card-head">
        <h2>Ieșirea pe porți</h2>
        <span className="tag">{p.runs > 1 ? `media pe ${p.runs} rulări` : 'o rulare'}</span>
      </header>
      <table className="zones">
        <thead>
          <tr>
            <th />
            <th className="num">Fără FLOW</th>
            <th className="num">Cu FLOW</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Vârful cozii la porți</td>
            <td className="num">{nf(qa)} de oameni</td>
            <td className="num">
              {nf(qb)} de oameni{change(qa, qb)}
            </td>
          </tr>
          <tr>
            <td>Așteptarea maximă</td>
            <td className="num">{nf(wa)} min</td>
            <td className="num">
              {nf(wb)} min{change(wa, wb)}
            </td>
          </tr>
          <tr>
            <td>Minute-persoană la coadă</td>
            <td className="num">{nf(ma)}</td>
            <td className="num">
              {nf(mb)}
              {change(ma, mb)}
            </td>
          </tr>
          {d.exit.wave && (
            <tr>
              <td>Vânzări în ora de după headliner</td>
              <td className="num">{nf(sa)} lei</td>
              <td className="num">
                {nf(sb)} lei{change(sa, sb)}
              </td>
            </tr>
          )}
          <tr>
            <td>„Mai stai”: propuse / acceptate</td>
            <td className="num">—</td>
            <td className="num">
              {nf(Math.round(rowOf(p, 'Au primit „mai stai”')))} / {nf(Math.round(rowOf(p, 'Au acceptat')))}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="muted small">
        Fiecare om care pleacă merge pe jos (~75 m/min) la poarta cea mai apropiată; cei cu FLOW, la poarta cu drum plus
        așteptare mai mici. Porțile scot câte ~{Math.round(c.exitLaneM * 82)} de oameni pe minut (culoar de {c.exitLaneM} m,
        debitul maxim Fruin: ipoteză). La închidere, la 03:00, ies toți cei rămași. Rezultatul depinde mult de capacitate:
        măsurat pe 8.12, cu 8 m nu se face coadă după headliner, cu 2 m se ajunge la 55 de minute fără FLOW și 14 cu FLOW.
        Încotro merg oamenii după poartă (parcare, autobuz) nu e modelat.
        {d.exit.wave &&
          ' Vânzările de după headliner cresc din ofertele FLOW obișnuite; „mai stai” pornește doar dacă și la poarta cea mai liberă s-ar aștepta peste 10 minute.'}
      </p>
    </div>
  );
}

function OffersCard({ run, pair }: { run: SimRun; pair: number }) {
  const p = run.offers[pair];
  const c = run.config;
  const row = (label: string) => rowOf(p, label);
  const n = (v: number) => nf(Math.round(v));
  const rows: [string, string, string][] = [
    ['Vânzări încasate', signedPct(row('Vânzări, FLOW cu reduceri, %')), signedPct(row('Vânzări, FLOW cu Jackpot, %'))],
    [
      'Vânzări pierdute la coadă',
      signedPct(row('Vânzări pierdute la coadă, FLOW cu reduceri, %')),
      signedPct(row('Vânzări pierdute la coadă, FLOW cu Jackpot, %')),
    ],
    [
      'Persoane-minute în zone foarte aglomerate',
      signedPct(row('Persoane-minute foarte aglomerate, FLOW cu reduceri, %')),
      signedPct(row('Persoane-minute foarte aglomerate, FLOW cu Jackpot, %')),
    ],
    ['Oferte folosite pe zi', n(row('Oferte folosite: reduceri')), n(row('Oferte folosite: Jackpot'))],
    [
      'Cât costă',
      `${n(row('Costul reducerilor, lei'))} lei, din vânzările standurilor`,
      `${n(row('Costul premiilor (sponsor), lei'))} lei, de la sponsor`,
    ],
  ];
  const disc = c.offers === 'reducere';
  return (
    <div className="card">
      <header className="card-head">
        <h2>Reduceri sau Jackpot</h2>
        <span className="tag">{p.runs > 1 ? `media pe ${p.runs} rulări · același public` : 'o rulare'}</span>
      </header>
      <table className="zones lead-table">
        <thead>
          <tr>
            <th>Față de ziua fără FLOW</th>
            <th className={disc ? 'num used' : 'num'}>FLOW cu reduceri{disc ? ' (zilele cu FLOW)' : ''}</th>
            <th className={disc ? 'num' : 'num used'}>FLOW cu Jackpot{disc ? '' : ' (zilele cu FLOW)'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="num">{a}</td>
              <td className="num">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        Aceleași reguli pentru amândouă: doar standuri din zone libere, cu loc de clienți, coduri limitate pe stand. Cu
        reduceri, clientul plătește cu {Math.round(c.discount * 100)}% mai puțin; cu Jackpot plătește prețul întreg și
        primește o șansă la un premiu. Ipoteze: Jackpot crește șansa de cumpărare cu {Math.round((c.jackpotUplift - 1) * 100)}%
        (reducerea cu {Math.round((c.dealUplift - 1) * 100)}%), un premiu costă ~{c.prizeCost} lei, {nf(c.prizesPerDay)} de
        premii pe zi. Ipoteza care decide: Jackpot atrage oamenii la stand cât o reducere. Măsurat pe 8.12: dacă atrage doar
        pe jumătate, iese cam ca reducerile la vânzări și mai slab la vânzările pierdute; cu 2.000 de premii pe zi, premiile
        se terminau până la 17:00 și Jackpot ieșea mai slab (vânzări −1,6%). Creșterea șansei de cumpărare contează doar la
        fashion: la mâncare și cafenele se cumpără oricum în 95% din cazuri.
      </p>
    </div>
  );
}

function Report({ d }: { d: DayResult }) {
  const k = d.kpi;
  const tries = k.transactions + k.lostSales;
  const maxHour = d.flow ? Math.max(0, ...d.areaSeries.map((_, s) => alertsInHour(d, s))) : 0;
  const zones = [...d.areas].sort((a, b) => b.peak - a.peak);
  const byRevenue = VENUES.map((v) => ({ v, s: d.venues[v.id] }));
  const top = [...byRevenue].sort((a, b) => b.s.revenue - a.s.revenue).slice(0, 10);
  const lost = byRevenue.filter((x) => x.s.lost > 0).sort((a, b) => b.s.lost - a.s.lost).slice(0, 5);
  const weak = byRevenue
    .filter((x) => COMMERCE[x.v.cat].price > 0)
    .sort((a, b) => a.s.revenue - b.s.revenue)
    .slice(0, 5);
  return (
    <>
      <div className="card">
        <h2>Raportul zilei</h2>
        <dl className="stats">
          <Kpi label="Vârf în stațiune" value={nf(k.peakPresent)} note="oameni în același timp" />
          <Kpi label="Vânzări încasate" value={lei(k.revenue)} note={`${lei(Math.round(k.revenue / d.people))} pe persoană`} />
          <Kpi label="Tranzacții" value={nf(k.transactions)} />
          <Kpi
            label="Vânzări pierdute la coadă"
            value={nf(k.lostSales)}
            note={`${tries ? Math.round((k.lostSales / tries) * 100) : 0}% din încercări · ~${lei(k.lostValue)}`}
          />
          <Kpi label="Drumuri făcute degeaba" value={nf(k.wastedTrips)} note="au găsit zona plină" />
          <Kpi label="Persoane-minute în zone foarte aglomerate" value={nf(k.crowdedPersonMin)} />
          <Kpi label="Mers pe jos" value={`${nf(k.avgWalkM)} m`} note="medie pe persoană" />
          {d.flow && (
            <Kpi
              label="Alerte aprobate"
              value={nf(k.alerts)}
              note={`în medie ${nf(Math.round((k.alerts / 11) * 10) / 10)} pe oră · cel mult ${maxHour} într-o oră`}
            />
          )}
        </dl>
      </div>
      <div className="card">
        <h2>Cele mai aglomerate zone</h2>
        <table className="zones">
          <thead>
            <tr>
              <th>Zonă</th>
              <th className="num">Vârf</th>
              <th>La ora</th>
              <th className="num">Min. aglomerat</th>
              <th className="num">Min. foarte aglomerat</th>
            </tr>
          </thead>
          <tbody>
            {zones.map((a) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td className={a.peak >= 85 ? 'num num-over' : 'num'}>{a.peak}%</td>
                <td>{a.peakAt}</td>
                <td className="num">{a.minAglomerat}</td>
                <td className="num">{a.minFoarte}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.alerts.length > 0 && (
          <p className="muted small">
            Alerte: {d.alerts.slice(0, 8).map((a) => `${a.at} ${a.area}`).join(' · ')}
            {d.alerts.length > 8 && ` · și încă ${d.alerts.length - 8}`}
          </p>
        )}
      </div>
      <div className="card">
        <h2>Vânzări după unde s-au dus oamenii</h2>
        <table className="zones">
          <thead>
            <tr>
              <th>Categorie</th>
              <th className="num">Vizite</th>
              <th className="num">Vânzări</th>
              <th className="num">Încasări</th>
              <th className="num">Pierdute la coadă</th>
            </tr>
          </thead>
          <tbody>
            {d.byCat.map((c) => (
              <tr key={c.cat}>
                <td>{c.label}</td>
                <td className="num">{nf(c.visits)}</td>
                <td className="num">{nf(c.transactions)}</td>
                <td className="num">{c.revenue ? lei(c.revenue) : '—'}</td>
                <td className="num">{nf(c.lost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="plusminus">
          <div>
            <h3>Top 10 locuri după încasări</h3>
            <ol className="recs">
              {top.map(({ v, s }) => (
                <li key={v.id}>
                  {v.name}: <strong>{lei(s.revenue)}</strong> <span className="muted">({nf(s.transactions)} vânzări)</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3>Unde s-au pierdut cele mai multe vânzări</h3>
            <ol className="recs">
              {lost.map(({ v, s }) => (
                <li key={v.id}>
                  {v.name}: <strong>{nf(s.lost)}</strong> clienți plecați
                </li>
              ))}
            </ol>
            <h3>Cele mai slabe încasări</h3>
            <ol className="recs">
              {weak.map(({ v, s }) => (
                <li key={v.id}>
                  {v.name}: <strong>{lei(s.revenue)}</strong>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      <div className="card">
        <h2>Personalități și evenimente</h2>
        <div className="plusminus">
          <table className="zones">
            <thead>
              <tr>
                <th>Personalitate</th>
                <th className="num">Oameni</th>
                <th className="num">Cheltuit în medie</th>
              </tr>
            </thead>
            <tbody>
              {d.byPersona.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="num">{nf(p.people)}</td>
                  <td className="num">{lei(p.avgSpend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="zones">
            <thead>
              <tr>
                <th>Eveniment</th>
                <th>Ore</th>
                <th className="num">Public maxim</th>
              </tr>
            </thead>
            <tbody>
              {d.events.map((e) => (
                <tr key={e.name}>
                  <td>
                    {e.name}
                    <br />
                    <span className="muted small">{e.venue}</span>
                  </td>
                  <td>{e.time}</td>
                  <td className="num">{nf(e.peak)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

const one = (v: number) => nf(Math.round(v * 10) / 10);

function RealismCard({ d }: { d: DayResult }) {
  const r = d.realism!;
  const rows = [...r.density].sort((a, b) => b.peakPerM2 - a.peakPerM2);
  return (
    <div className="card">
      <h2>Intrare, cozi, toalete, densitate</h2>
      <p className="muted">
        Parametri din planurile festivalurilor reale (Longitude 2024, Beyond the Pale 2023, Purple Guide, Weidmann).
        Numărul de benzi și de cabine NIBIRU nu îl știm: sunt ipoteze, în shared/world.ts.
      </p>
      <dl className="stats">
        <Kpi
          label="Așteptare la intrare"
          value={`${one(r.entry.avgWaitMin)} min`}
          note={`medie · cel mult ${nf(r.entry.maxWaitMin)} min · ${r.entry.lanesPerGate} benzi pe poartă${
            r.entry.neverIn > 0 ? ` · ${nf(r.entry.neverIn)} n-au mai intrat` : ''
          }`}
        />
        <Kpi
          label="Coada maximă la intrare"
          value={nf(r.entry.peakQueue)}
          note={r.entry.fullMin > 0 ? `${r.entry.fullMin} min cu stațiunea la 90%` : 'oameni, la ambele porți'}
        />
        <Kpi
          label="Așteptare la standuri"
          value={`${one(r.venues.avgWaitMin)} min estimat la intrare`}
          note={`~${one(r.venues.joined > 0 ? r.venues.queuePersonMin / r.venues.joined : 0)} min pierdut efectiv (legea lui Little) · simulat · ${nf(r.venues.balked)} au renunțat văzând coada`}
        />
        <Kpi
          label="Toalete"
          value={`${one(r.toilets.avgWaitMin)} min`}
          note={`așteptare medie · ${nf(r.toilets.trips)} vizite · ${nf(r.toilets.units)} cabine presupuse`}
        />
      </dl>
      <h3>Densitatea maximă pe zonă</h3>
      <table className="zones">
        <thead>
          <tr>
            <th>Zonă</th>
            <th className="num">m² utili</th>
            <th className="num">Capacitate</th>
            <th className="num">Vârf (oameni/m²)</th>
            <th className="num">Min. peste 4/m²</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => {
            const a = AREAS.find((z) => z.id === x.id)!;
            return (
              <tr key={x.id}>
                <td>{a.name}</td>
                <td className="num">{nf(x.usableM2)}</td>
                <td className="num">{nf(a.cap)}</td>
                <td className="num">{one(x.peakPerM2)}</td>
                <td className="num">{x.minCritic}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StylesCard({ d }: { d: DayResult }) {
  const rows = [...d.byStyle!].sort((a, b) => b.people - a.people);
  return (
    <div className="card">
      <h2>Stiluri de decizie</h2>
      <p className="muted">
        Cele 10 profiluri din simularea colegului (campus-sim), puse peste cele 6 personalități: personalitatea spune ce îi
        place omului, stilul spune cum alege (drum, aglomerație, preț, răbdare la coadă, pas).
      </p>
      <table className="zones">
        <thead>
          <tr>
            <th>Stil</th>
            <th className="num">Oameni</th>
            <th className="num">Lei de persoană</th>
            <th className="num">Au renunțat la coadă</th>
            <th className="num">Așteptare medie (min)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td className="num">{nf(s.people)}</td>
              <td className="num">{nf(s.avgSpend)}</td>
              <td className="num">{nf(s.balked)}</td>
              <td className="num">{nf(s.avgWaitMin)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Assumptions({ run }: { run: SimRun }) {
  const c = run.config;
  const follow = Math.round(c.followRate * 100);
  return (
    <details className="card assumptions">
      <summary>Ipotezele din spatele cifrelor</summary>
      <ul>
        <li>Toate cifrele sunt rezultatul unui model, nu date NIBIRU. Programul zilelor este cel publicat pe nibiru.net.</li>
        <li>
          {nf(c.people)} de oameni pe zi este peste zilele declarate public pentru 2026 (42.000 în medie, 70.000 la vârf).
        </li>
        <li>
          Capacitățile zonelor sunt alese de noi, potrivite pe cererea din model astfel încât ziua fără FLOW să aibă și zone
          aglomerate, și zone liniștite. Care zone ies aglomerate în zilele 1–3 este deci în mare parte o alegere, nu o
          descoperire.
        </li>
        <li>Prețurile, ritmul de servire și gusturile personalităților sunt tot ipoteze.</li>
        <li>
          Mecanismul FLOW a fost corectat de trei ori după ce am văzut rezultate: prima variantă muta aglomerația în zonele
          libere și scădea vânzările cu ~7%; am adăugat dozarea pe zonă, codurile limitate pe stand și excluderea
          standurilor pline. Pe 8.12, alerta s-a schimbat din penalizare pentru toți cei cu FLOW în sugestie trimisă doar
          câtor trebuie (O4); schimbarea a fost decisă înainte de a-i vedea rezultatele. Tot pe 8.12, alerta pornește pe
          prognoza liniară la 15 minute (înainte: zona peste 70% și prognoza la 10 minute peste 85%), ca operatorul să afle
          mai devreme. Prognoza liniară a fost aleasă pe un prototip; 15 minute în loc de 20 au fost alese după măsurare,
          pentru mai puține alerte false, și verificate pe alte 5 rulări.
        </li>
        <li>Pozițiile locurilor sunt citite de pe harta oficială și sunt aproximative.</li>
        <li>
          Cu FLOW: {Math.round(c.adoption * 100)}% din public vede starea zonelor, primește alternative doar cât loc are zona
          și nu primește sugestii spre standuri pline. Operatorul aprobă fiecare alertă după {c.operatorDelayMin} minute.
        </li>
        <li>
          Oferte: reducere de {Math.round(c.discount * 100)}%, doar la mâncare, cafenele/baruri și magazine, doar în zone
          libere, cu număr limitat de coduri pe stand. Partenerii sunt doar activări, fără vânzări în model.
        </li>
        <li>
          {c.estimator === 'senzori'
            ? `FLOW decide pe estimarea din senzori simulați (porți, camere, Wi-Fi, aplicație, case; zgomot ×${nf(c.sensorNoise)}), nu pe adevăr. Rapoartele de mai sus și harta din Simulare sunt pe adevărul modelului; Operator și Utilizator arată ce a estimat FLOW.`
            : 'FLOW decide pe adevărul modelului, ca și cum ar ști exact câți oameni sunt în fiecare zonă. Comută pe „Estimarea din senzori” ca să vezi ce costă faptul că nu știe.'}
        </li>
        <li>
          Alertele anunță doar câți trebuie: cei care trebuie să plece ca zona să ajungă sub {c.redirectTarget}%, împărțiți
          la {follow}%, cât presupunem că urmează sugestia. Plafonul este numărul celor cu aplicația din zonă. Cei anunțați
          sunt împărțiți pe cel mult 3 zone libere din apropiere, după locul liber din fiecare. Notificarea ajunge doar la
          telefoanele din zonă (ipoteză: geofencing pe telefon). Cine o urmează pleacă imediat, iar în model o urmează tot{' '}
          {follow}%.
        </li>
        <li>
          Cele două zile dintr-o pereche au același public și aceleași zaruri: diferă doar deciziile schimbate de FLOW.
        </li>
        <li>
          Zilele afișate sunt prima rulare. Tabelul „Cât ține rezultatul de hazard” repetă totul de {c.runs} ori cu alte
          zaruri și arată media și extremele.
        </li>
        <li>
          {c.hysteresis > 0
            ? `Starea pe care o publică FLOW urcă la prag și coboară abia cu ${c.hysteresis} puncte sub el. Minutele din rapoarte sunt numărate după pragurile brute.`
            : 'Starea zonelor urmează pragurile brute. Se poate face „lipicioasă” din Configurare: mai puține schimbări de stare, dar vânzări ceva mai mici în model.'}
        </li>
      </ul>
      <p className="muted small">Calculul celor 9 rulări a durat {nf(run.tookMs)} ms.</p>
    </details>
  );
}

// ---- Configurarea (10a A4): starea se inițializează o singură dată, la montare (cheia = id-ul rulării). ----

const pct = (v: number) => `${Math.round(v * 100)}%`;

// Comutatorul sugestiilor (01, F210C): kitul, „orice loc” și bonusul β = 2 pentru aceeași categorie.
const SUGGESTION_MODES: { text: string; sameCategory: boolean; sameCategoryBonus: number | null }[] = [
  { text: 'aceeași categorie, în zonă liberă', sameCategory: true, sameCategoryBonus: null },
  { text: 'orice loc din zonă liberă', sameCategory: false, sameCategoryBonus: null },
  {
    text: 'orice loc din zonă liberă, cu preferință pentru aceeași categorie (recomandat)',
    sameCategory: true,
    sameCategoryBonus: 2,
  },
];

// Logica FLOW dintr-o apăsare: kitul (toate regulile noi oprite, implicit) sau configurația finală din laborator
// (01 + 07 + 08 + 09), verificată pe vectori în server/daysim-logica.test.ts.
type LogicKeys = 'sameCategory' | 'sameCategoryBonus' | 'venueWaitFilter' | 'redirectFixes' | 'targetAvoidForecast';
const LOGIC_PRESETS: { text: string; config: Pick<SimConfig, LogicKeys> }[] = [
  {
    text: 'ca în kit',
    config: { sameCategory: true, sameCategoryBonus: null, venueWaitFilter: null, redirectFixes: false, targetAvoidForecast: false },
  },
  {
    text: 'configurația finală din laborator (recomandat)',
    config: { sameCategory: true, sameCategoryBonus: 2, venueWaitFilter: 0.5, redirectFixes: true, targetAvoidForecast: true },
  },
];

function ConfigCard({ initial, busy, onRun }: { initial: SimConfig; busy: boolean; onRun: (c: SimConfig) => void }) {
  const [c, setC] = useState<SimConfig>(initial);
  const set = <K extends keyof SimConfig>(k: K, v: SimConfig[K]) => setC((o) => ({ ...o, [k]: v }));
  const mixSum = c.mix.reduce((t, x) => t + x, 0);
  const range = (k: keyof SimConfig, min: number, max: number, step: number) => (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={c[k] as number}
      onChange={(e) => set(k, Number(e.target.value) as never)}
    />
  );
  const group = <V,>(title: string, aria: string, k: keyof SimConfig, opts: [V, string][]) => (
    <div className="pick-area">
      <span>{title}</span>
      <div className="pick" role="group" aria-label={aria}>
        {opts.map(([v, text]) => (
          <button
            key={String(v)}
            type="button"
            className={c[k] === v ? 'active' : undefined}
            aria-pressed={c[k] === v}
            onClick={() => set(k, v as never)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onRun(c);
  };
  return (
    <section className="card">
      <h2>Configurare</h2>
      <form className="config" onSubmit={submit}>
        <label>
          Oameni pe zi
          <input
            type="number"
            min={1000}
            max={150000}
            step={1000}
            value={c.people}
            onChange={(e) => set('people', Number(e.target.value))}
          />
        </label>
        <label>
          Folosesc FLOW: {pct(c.adoption)}
          {range('adoption', 0, 1, 0.05)}
        </label>
        <label>
          Reducerea unei oferte: {pct(c.discount)}
          {range('discount', 0, 0.5, 0.05)}
        </label>
        <label>
          Cu ofertă, șansa de a cumpăra crește de {c.dealUplift.toFixed(2)}× (ipoteză)
          {range('dealUplift', 1, 2, 0.05)}
        </label>
        <label>
          Operatorul aprobă după {c.operatorDelayMin} min
          {range('operatorDelayMin', 0, 30, 5)}
        </label>
        <fieldset>
          <legend>Personalități în public</legend>
          {PERSONAS.map((p, i) => (
            <label key={p.id} title={p.about}>
              {p.name}: {pct(c.mix[i] / mixSum)}
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.01}
                value={c.mix[i]}
                onChange={(e) => set('mix', c.mix.map((x, j) => (j === i ? Number(e.target.value) : x)))}
              />
            </label>
          ))}
        </fieldset>
        {group('Deciziile FLOW se iau pe', 'Pe ce decide FLOW', 'estimator', [
          ['senzori', 'Estimarea din senzori'],
          ['adevar', 'Adevărul modelului'],
        ])}
        {c.estimator === 'senzori' && (
          <label>
            Zgomotul senzorilor: ×{nf(c.sensorNoise)} (ipotezele din „Surse de date”)
            {range('sensorNoise', 0, 2, 0.25)}
          </label>
        )}
        {group('Cine are o ofertă primește', 'Tipul ofertelor', 'offers', [
          ['reducere', `reducere de ${pct(c.discount)}`],
          ['jackpot', 'Jackpot: premiu de la sponsor'],
        ])}
        <div className="pick-area">
          <span>Logica FLOW</span>
          <div className="pick" role="group" aria-label="Logica FLOW">
            {LOGIC_PRESETS.map((p) => {
              const on = (Object.keys(p.config) as (keyof typeof p.config)[]).every((k) => c[k] === p.config[k]);
              return (
                <button
                  key={p.text}
                  type="button"
                  className={on ? 'active' : undefined}
                  aria-pressed={on}
                  onClick={() => setC((o) => ({ ...o, ...p.config }))}
                >
                  {p.text}
                </button>
              );
            })}
          </div>
        </div>
        <div className="pick-area">
          <span>Sugestiile FLOW propun</span>
          <div className="pick" role="group" aria-label="Ce propun sugestiile">
            {SUGGESTION_MODES.map((m) => {
              const on = c.sameCategory === m.sameCategory && c.sameCategoryBonus === m.sameCategoryBonus;
              return (
                <button
                  key={m.text}
                  type="button"
                  className={on ? 'active' : undefined}
                  aria-pressed={on}
                  onClick={() => setC((o) => ({ ...o, sameCategory: m.sameCategory, sameCategoryBonus: m.sameCategoryBonus }))}
                >
                  {m.text}
                </button>
              );
            })}
          </div>
        </div>
        {group('Filtrul pe coada standului (θ)', 'Filtrul pe coada standului', 'venueWaitFilter', [
          [null, 'oprit'],
          [0.5, 'θ = 0,5: fără alternative cu coada peste jumătate din răbdare'],
        ])}
        {group('Planul alertei', 'Planul alertei', 'redirectFixes', [
          [false, 'ca în kit'],
          [true, 'corectat: zone pe alei, doar cei disponibili, rata estimată din răspunsuri'],
        ])}
        {group('Zona-țintă a unei alerte', 'Prognoza în alegerea zonei-țintă', 'targetAvoidForecast', [
          [false, 'orice zonă liberă (kit)'],
          [true, 'fără zonele cu prognoza peste 60% în 30 de minute'],
        ])}
        {group('FLOW îi ține pe oameni departe de', 'Ce zone evită FLOW', 'penalizeBusy', [
          [false, 'zonele „Foarte aglomerat”'],
          [true, 'și zonele „Aglomerat”'],
        ])}
        <label>
          Jackpot: {nf(c.prizesPerDay)} de premii pe zi, ~{c.prizeCost} lei premiul (ipoteză; plătit de sponsor)
          {range('prizesPerDay', 0, 20000, 1000)}
        </label>
        <label>
          Jackpot crește șansa de cumpărare cu {pct(c.jackpotUplift - 1)} (ipoteză; reducerea: {pct(c.dealUplift - 1)})
          {range('jackpotUplift', 1, 1.5, 0.05)}
        </label>
        {group('La o alertă, zona trebuie adusă sub', 'Ținta alertelor', 'redirectTarget', [
          [85, '85%: iese din „Foarte aglomerat”'],
          [60, '60%: devine „Liber”'],
        ])}
        <label>
          Din cei anunțați urmează sugestia {pct(c.followRate)} (ipoteză, S1/S2: 20–35%)
          {range('followRate', 0.2, 0.35, 0.05)}
        </label>
        <label>
          După headliner pleacă acasă {pct(c.exitShare)} din public, în 30 de minute (ipoteză; doar ziua 7–8)
          {range('exitShare', 0, 1, 0.1)}
        </label>
        <label>
          Culoar de ieșire: {c.exitLaneM} m pe poartă, ~{Math.round(c.exitLaneM * 82)} de oameni pe minut (ipoteză)
          {range('exitLaneM', 1, 12, 1)}
        </label>
        <label>
          Acceptă „mai stai” {pct(c.stayAccept)} (ipoteză: 20–40%)
          {range('stayAccept', 0.2, 0.4, 0.05)}
        </label>
        <label>
          Starea revine abia cu {c.hysteresis} puncte sub prag
          {range('hysteresis', 0, 20, 5)}
        </label>
        <label>
          Rulări cu hazard diferit: {c.runs}
          {range('runs', 1, 10, 1)}
        </label>
        <label>
          Sămânța de hazard
          <input type="number" min={1} max={999999} value={c.seed} onChange={(e) => set('seed', Number(e.target.value))} />
        </label>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Se calculează…' : `Rulează cele ${DAYS.length} zile`}
        </button>
      </form>
    </section>
  );
}
