// Operatorul demo-ului live, /live (10b §2; textele: 12 §6.2): aceeași zi „cu FLOW” ca în HUD, din motorul
// simulării pe zile; de la ora preluării operatorul aprobă sau respinge alertele.
import { useState, type FormEvent } from 'react';
import { ZONES, zoneById } from '../../shared/fixture';
import { fruinOf } from '../../shared/rules';
import type { OpsState, Trend, ZoneDef } from '../../shared/types';
import { SCENARIOS, clockOf } from '../../shared/world';
import { call, opsKey, setOpsKey } from '../api';
import { QrCard, ResultsCard } from '../components/Cards';
import { FestivalMap, MapLegend } from '../components/FestivalMap';
import { MapSwitch } from '../components/MapSwitch';
import { SimBadge, StatusChip } from '../components/Status';
import { useFlowState } from '../useFlowState';

const TREND: Record<Trend, string> = { up: '↑ crește', flat: '→ stabil', down: '↓ scade' };
const AI_TEXT: Record<OpsState['ai'], string> = {
  idle: 'AI: în așteptare',
  pending: 'AI: Claude scrie…',
  ai: 'AI: Claude',
  rules: 'Rezervă: reguli',
};
const PHASE_TEXT: Record<OpsState['phase'], string> = {
  idle: 'Alege ziua și ora preluării',
  running: 'Simularea rulează: un pas de 5 minute la 5 secunde',
  results: 'Rezultatele serii',
};
// Ora preluării: din jumătate în jumătate de oră, 18:00–01:00 (pașii 24–108).
const FROM = Array.from({ length: 15 }, (_, k) => 24 + 6 * k);

// Oameni/m² pe suprafața reală, cu litera Fruin din valoarea nerotunjită.
function perM2(z: ZoneDef, density: number): string {
  const v = (z.cap * density) / 100 / z.m2;
  return `${v.toLocaleString('ro-RO', { maximumFractionDigits: 1 })} · ${fruinOf(v)}`;
}

function demoPhone(): string {
  let n = sessionStorage.getItem('flow-demo');
  if (!n) {
    n = String(Date.now());
    sessionStorage.setItem('flow-demo', n);
  }
  return n;
}

const nf = (n: number) => n.toLocaleString('ro-RO');
const zoneList = (ids: string[]) => ids.map((id) => zoneById(id).short).join(', ');

export function OpsDashboard() {
  const [key, setKey] = useState(opsKey);
  const { state, error, refresh } = useFlowState<OpsState>('/api/ops/state', key);
  const [notice, setNotice] = useState<string | null>(null);
  const [phone, setPhone] = useState(demoPhone);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(0);
  const [from, setFrom] = useState(60);

  if (error?.status === 401) {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const k = String(new FormData(e.currentTarget).get('key') ?? '');
      if (k) {
        setOpsKey(k);
        setKey(k);
      }
    };
    return (
      <main className="o-gate">
        <h1 className="wordmark">FLOW · operator</h1>
        <p className="muted">Deschide linkul de operator afișat în consola serverului sau introdu cheia.</p>
        <form onSubmit={submit}>
          <label>
            Cheia de operator
            <input type="password" name="key" autoComplete="off" />
          </label>
          <button className="btn btn-primary">Intră</button>
        </form>
      </main>
    );
  }
  if (!state) return <main className="o-gate muted">{error ? `Eroare: ${error.message}` : 'Se încarcă…'}</main>;

  const act = async (action: string, body: object = {}) => {
    setBusy(true);
    try {
      await call(`/api/ops/${action}`, body, key);
      setNotice(null);
    } catch (e) {
      setNotice((e as Error).message);
    }
    try {
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const newPhone = () => {
    const n = String(Date.now());
    sessionStorage.setItem('flow-demo', n);
    setPhone(n);
  };

  const sc = SCENARIOS[state.scenario];
  const running = state.phase === 'running';
  const scanned = state.claims.filter((c) => c.scannedAt).length;

  return (
    <main className="o-app">
      <header className="o-header">
        <div className="fx-seg" role="group" aria-label="Seara înregistrată sau demo-ul live">
          <a href={`/ops${location.search}`}>Reluare</a>
          <button type="button" aria-pressed="true">
            Live
          </button>
        </div>
        <div>
          <h1 className="wordmark">FLOW · operator</h1>
          <p className="muted small">
            {state.phase === 'idle' ? PHASE_TEXT.idle : `${sc.title} · ${sc.date} · ora simulată ${state.clock} · ${PHASE_TEXT[state.phase]}`}
          </p>
        </div>
        <SimBadge text="DATE SIMULATE" />
        <span className={`ai-badge ai-${state.ai}`} title={state.aiNote ?? undefined}>
          {AI_TEXT[state.ai]}
        </span>
        <div className="o-controls">
          {state.phase === 'idle' ? (
            <>
              <label>
                <span className="sr-only">Ziua</span>
                <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                  {SCENARIOS.map((s, i) => (
                    <option key={s.id} value={i}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Preiei de la{' '}
                <select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
                  {FROM.map((s) => (
                    <option key={s} value={s}>
                      {clockOf(s)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-primary" disabled={busy} onClick={() => act('start', { scenario: day, from })}>
                {busy ? 'Se pregătește ziua…' : 'Pornește simularea'}
              </button>
            </>
          ) : (
            <button className="btn btn-primary" disabled={!running || busy} onClick={() => act('end')}>
              Încheie și vezi rezultatele
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => (state.phase !== 'running' || confirm('Ștergi simularea în curs?')) && void act('reset')}>
            Reset
          </button>
          <button
            className={`btn ${state.emergency ? 'btn-danger' : 'btn-ghost'}`}
            aria-pressed={state.emergency}
            disabled={!running}
            onClick={() => act('emergency', { on: !state.emergency })}
          >
            {state.emergency ? 'Oprește modul urgență' : 'Mod urgență'}
          </button>
        </div>
      </header>

      {notice && (
        <p className="banner banner-warn" role="status">
          {notice}
        </p>
      )}

      {state.help.map((h) => (
        <section key={h.pid} className="banner banner-emergency" role="alert">
          <h2>Cerere de ajutor · simulată</h2>
          <p>
            Un participant din <strong>{zoneById(h.zoneId).name}</strong> a cerut ajutor la {h.at}. Cel mai apropiat punct
            de ajutor: {h.point}. Zona lui e marcată cu roșu pe hartă.
          </p>
          {h.ack ? (
            <p className="muted small">Cerere preluată. Participantul a fost anunțat.</p>
          ) : (
            <div className="actions">
              <button className="btn btn-danger" onClick={() => act('help-ack', { pid: h.pid })}>
                Am preluat cererea
              </button>
            </div>
          )}
        </section>
      ))}

      <div className="o-grid">
        <div className="o-col">
          <section className="card">
            <MapSwitch source={{ live: true, ops: true }}>
              <FestivalMap zones={state.zones} showDensity help={state.help.map((h) => h.zoneId)} />
            </MapSwitch>
            <MapLegend />
          </section>
          <section className="card">
            <h2>Zone</h2>
            <table className="zones">
              <thead>
                <tr>
                  <th>Zonă și stare</th>
                  <th className="num">Estimat</th>
                  <th className="num">Oameni</th>
                  <th className="num">Oameni/m²</th>
                  <th>Tendință</th>
                  <th className="num">În 15 min</th>
                </tr>
              </thead>
              <tbody>
                {ZONES.map((def) => {
                  const z = state.zones.find((s) => s.id === def.id)!;
                  return (
                    <tr key={def.id}>
                      <td>
                        {def.name}
                        <br />
                        <StatusChip status={z.status} />
                      </td>
                      <td className="num">{z.density}%</td>
                      <td className="num">{nf(z.people)}</td>
                      <td className="num">{perM2(def, z.density)}</td>
                      <td>{TREND[z.trend]}</td>
                      <td className={`num${z.forecast >= 85 ? ' num-over' : ''}`}>{z.forecast}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small">
              Aceeași simulare ca în HUD (ziua cu FLOW): 100.000 de oameni simulați. „Estimat” e ce vede FLOW din senzori;
              „Oameni”, adevărul modelului. Praguri: sub 60% liber, peste 85% foarte aglomerat. Oameni/m²: pe suprafața
              reală a zonei (OpenStreetMap), cu nivelul Fruin de la A (liber) la F (blocat).
            </p>
          </section>
        </div>

        <div className="o-col">
          {state.results && <ResultsCard results={state.results} />}

          <section className={`card alert alert-${state.pending.length ? 'pending' : 'none'}`}>
            <div className="card-head">
              <h2>Alerte în așteptare</h2>
              {state.pending.length > 0 && <span className="tag">{state.pending.length}</span>}
            </div>
            {state.pending.length === 0 ? (
              <p className="muted">
                {state.phase === 'idle'
                  ? `Până la ${clockOf(from)} decide regula automată, exact ca în HUD; de acolo, alertele te așteaptă aici.`
                  : 'Nicio alertă. FLOW avertizează când o zonă trece, acum sau în prognoză, de „Foarte aglomerat”.'}
              </p>
            ) : (
              state.pending.map((p) => (
                <div key={p.facts.zoneId} className="proposal">
                  <p className="alert-summary">
                    {zoneById(p.facts.zoneId).name} · din {p.since}
                    {p.queued && <span className="tag">{p.queued === 'approve' ? 'Aprobată' : 'Respinsă'} · la pasul următor</span>}
                  </p>
                  <dl className="stats">
                    <div>
                      <dt>Estimat acum</dt>
                      <dd>{state.zones.find((z) => z.id === p.facts.zoneId)?.density ?? '—'}%</dd>
                    </div>
                    <div>
                      <dt>La alertă</dt>
                      <dd>{p.facts.density}%</dd>
                    </div>
                    <div>
                      <dt>În 15 min</dt>
                      <dd>{p.facts.forecast}%</dd>
                    </div>
                  </dl>
                  <p className="small">
                    {p.source === 'ai' && <span className="muted">Rezumat AI · </span>}
                    {p.summary}
                  </p>
                  {!p.queued && (
                    <div className="actions">
                      <button className="btn btn-primary" disabled={busy} onClick={() => act('approve', { zone: p.facts.zoneId })}>
                        Aprobă mesajul și traseele
                      </button>
                      <button className="btn btn-secondary" disabled={busy} onClick={() => act('reject', { zone: p.facts.zoneId })}>
                        Respinge
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
            <p className="muted small">
              La aprobare, FLOW calculează planul (câți oameni, spre ce zone) și trimite invitațiile la pasul următor.
            </p>
          </section>

          {state.sent.length > 0 && (
            <section className="card">
              <h2>Alerte trimise</h2>
              <ul className="log">
                {state.sent.map((a) => (
                  <li key={`${a.zoneId}-${a.at}`}>
                    <span className="muted">{a.at}</span> <strong>{zoneById(a.zoneId).short}</strong>:{' '}
                    {a.plan.notify > 0
                      ? `${nf(a.notified)} invitații, ${nf(a.followers)} urmează sugestia`
                      : 'nimic de mutat, doar mesajul public'}
                    {a.plan.split.length > 0 && ` · spre ${zoneList(a.plan.split.map((x) => x.id))}`}
                    {a.open && <span className="tag">în curs</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div className="card-head">
              <h2>Ofertele FLOW</h2>
              <span className="tag">{state.offers ? 'Pornite' : 'Oprite'}</span>
            </div>
            <p>
              {state.deals.length} standuri cu ofertă acum; oamenii din simulare iau codurile pe loc. FLOW pune oferte doar la standuri
              din zone libere, cu loc la coadă.
            </p>
            <div className="actions">
              <button
                className={`btn ${state.offers ? 'btn-secondary' : 'btn-primary'}`}
                aria-pressed={state.offers}
                disabled={!running || state.emergency}
                onClick={() => act('offer', { on: !state.offers })}
              >
                {state.offers ? 'Oprește ofertele' : 'Pornește ofertele'}
              </button>
            </div>
            <h3>
              Coduri de pe telefoane: {state.claims.length} revendicate, {scanned} scanate
            </h3>
            {state.claims.length > 0 && (
              <table className="zones">
                <thead>
                  <tr>
                    <th>Cod</th>
                    <th>Stand</th>
                    <th>Revendicat</th>
                    <th>Scanat</th>
                  </tr>
                </thead>
                <tbody>
                  {state.claims.map((c) => (
                    <tr key={c.code}>
                      <td className="code">{c.code}</td>
                      <td>{c.venue}</td>
                      <td>{c.claimedAt}</td>
                      <td>{c.scannedAt ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2>Jurnal</h2>
            <ul className="log">
              {state.log.length === 0 ? (
                <li className="muted">Nimic încă.</li>
              ) : (
                state.log.slice(0, 10).map((l, i) => (
                  <li key={state.log.length - i}>
                    <span className="muted">{l.clock}</span> {l.text}
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>

        <div className="o-col o-side">
          <section className="card phone-card">
            <div className="card-head">
              <h2>Participant</h2>
              <button className="btn btn-ghost btn-small" onClick={newPhone}>
                Participant nou
              </button>
            </div>
            <div className="phone">
              <iframe key={phone} src={`/p/harta?pid=demo-${phone}`} title="Aplicația participantului" />
            </div>
          </section>
          <section className="card">
            <h2>Pentru juriu</h2>
            <QrCard value={state.publicUrl} caption={state.publicUrl} size={148} />
            <p className="muted small center">
              Scanează ca să intri în simulare: telefonul tău devine unul dintre cei 100.000 de oameni.{' '}
              {state.participants} participanți conectați, {state.phones} cu om în simulare.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
