// Operatorul demo-ului live, /live (10b §2; textele: 12 §6.2).
import { useState, type FormEvent } from 'react';
import { DAY_LABEL, OPTIONS, PHASE_INFO, SPONSOR, VIBES, ZONES, zoneById } from '../../shared/fixture';
import { REDIRECT, fruinOf, redirectSummary } from '../../shared/rules';
import type { OpsState, Trend, ZoneDef } from '../../shared/types';
import { call, opsKey, setOpsKey } from '../api';
import { QrCard, ResultsCard } from '../components/Cards';
import { FestivalMap, MapLegend } from '../components/FestivalMap';
import { SimBadge, StatusChip } from '../components/Status';
import { useFlowState } from '../useFlowState';

const TREND: Record<Trend, string> = { up: '↑ crește', flat: '→ stabil', down: '↓ scade' };
const AI_TEXT: Record<OpsState['ai'], string> = {
  idle: 'AI: în așteptare',
  pending: 'AI: Claude scrie…',
  ai: 'AI: Claude',
  rules: 'Rezervă: reguli',
};
const DECISION_TAG = { pending: 'Așteaptă decizia', approved: 'Aprobată', rejected: 'Respinsă' };
const OFFER_TAG = { off: 'Oprită', active: 'Activă', paused_auto: 'Oprită automat' };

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

export function OpsDashboard() {
  const [key, setKey] = useState(opsKey);
  const { state, error, refresh } = useFlowState<OpsState>('/api/ops/state', key);
  const [notice, setNotice] = useState<string | null>(null);
  const [phone, setPhone] = useState(demoPhone);
  const [deciding, setDeciding] = useState(false);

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
    const isDecision = action === 'approve' || action === 'reject';
    if (isDecision) setDeciding(true);
    try {
      await call(`/api/ops/${action}`, body, key);
      setNotice(null);
    } catch (e) {
      setNotice((e as Error).message);
    }
    if (isDecision) {
      try {
        await refresh();
      } finally {
        setDeciding(false);
      }
    } else void refresh();
  };
  const newPhone = () => {
    const n = String(Date.now());
    sessionStorage.setItem('flow-demo', n);
    setPhone(n);
  };

  const { alert, offer } = state;
  const partners = state.zones.find((z) => z.id === SPONSOR.zoneId)!;
  const scanned = state.claims.filter((c) => c.scannedAt).length;

  return (
    <main className="o-app">
      <header className="o-header">
        <div>
          <h1 className="wordmark">FLOW · operator</h1>
          <p className="muted small">
            {DAY_LABEL} · ora simulată {state.clock} · {PHASE_INFO[state.phase].label}
          </p>
        </div>
        <SimBadge text="DATE SIMULATE" />
        <span className={`ai-badge ai-${state.ai}`} title={state.aiNote ?? undefined}>
          {AI_TEXT[state.ai]}
        </span>
        <div className="o-controls">
          {state.phase === 'idle' ? (
            <button className="btn btn-primary" onClick={() => act('start')}>
              Pornește simularea
            </button>
          ) : (
            <button className="btn btn-primary" disabled={state.phase === 'results'} onClick={() => act('next')}>
              Pasul următor
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => act('reset')}>
            Reset
          </button>
          <button
            className={`btn ${state.emergency ? 'btn-danger' : 'btn-ghost'}`}
            aria-pressed={state.emergency}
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
            <FestivalMap zones={state.zones} showDensity help={state.help.map((h) => h.zoneId)} />
            <MapLegend />
          </section>
          <section className="card">
            <h2>Zone</h2>
            <table className="zones">
              <thead>
                <tr>
                  <th>Zonă</th>
                  <th>Stare</th>
                  <th className="num">Acum</th>
                  <th className="num">Oameni/m²</th>
                  <th>Tendință</th>
                  <th className="num">În 10 min</th>
                </tr>
              </thead>
              <tbody>
                {ZONES.map((def) => {
                  const z = state.zones.find((s) => s.id === def.id)!;
                  return (
                    <tr key={def.id}>
                      <td>{def.name}</td>
                      <td>
                        <StatusChip status={z.status} />
                      </td>
                      <td className="num">{z.density}%</td>
                      <td className="num">{perM2(def, z.density)}</td>
                      <td>{TREND[z.trend]}</td>
                      <td className={`num${z.forecast10 >= 85 ? ' num-over' : ''}`}>{z.forecast10}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small">
              Praguri demo: sub 60% liber, peste 85% foarte aglomerat. Nu sunt capacități reale. Oameni/m²: pe suprafața
              reală a zonei (OpenStreetMap), cu nivelul Fruin de la A (liber) la F (blocat); doar afișare.
            </p>
          </section>
        </div>

        <div className="o-col">
          {state.results && <ResultsCard results={state.results} />}

          <div className={`card alert alert-${alert?.decision ?? 'none'}`}>
            <div className="card-head">
              <h2>Alertă</h2>
              {alert && <span className="tag">{DECISION_TAG[alert.decision]}</span>}
            </div>
            {!alert ? (
              <p className="muted">Nicio alertă. FLOW avertizează când estimarea unei zone trece de pragul demo.</p>
            ) : (
              <>
                <p className="alert-summary">{zoneById(alert.facts.zoneId).name} · {alert.facts.eventName} la {alert.facts.eventTime}</p>
                <dl className="stats">
                  <div>
                    <dt>La alertă</dt>
                    <dd>{alert.facts.density}%</dd>
                  </div>
                  <div>
                    <dt>În 10 min</dt>
                    <dd>{alert.facts.forecast10}%</dd>
                  </div>
                  <div>
                    <dt>Acum</dt>
                    <dd>{state.zones.find((z) => z.id === alert.facts.zoneId)?.density ?? '—'}%</dd>
                  </div>
                </dl>
                <p className="muted small">
                  La declanșare, ritmul era de +{alert.facts.slope} pp/min. Prognoza se referă la acel moment.
                </p>
                {alert.source === 'ai' && <p className="small">Rezumat AI la alertă · {alert.summary}</p>}
                <div className="alert-plan">
                  {alert.plan.notify > 0 ? (
                    <>
                      <strong>{alert.plan.notify.toLocaleString('ro-RO')} invitații propuse</strong>
                      <span> · țintă de redistribuire {alert.plan.move.toLocaleString('ro-RO')} persoane</span>
                      <p className="muted small">
                        Rată presupusă de răspuns {Math.round(REDIRECT.followRate * 100)}%
                        {alert.plan.capped === 'aplicatie' && ' · Limită de participanți cu aplicația'}
                        {alert.plan.capped === 'loc' && ' · Limită de locuri disponibile'}
                      </p>
                    </>
                  ) : redirectSummary(alert.plan, REDIRECT.target, (id) => zoneById(id).short)}
                </div>
                <div className="proposal">
                  <span className="eyebrow">Mesaj public propus</span>
                  <p>{alert.publicMessage}</p>
                </div>
                {alert.decision !== 'approved' && (
                  <div className="actions">
                    <button className="btn btn-primary" disabled={deciding} onClick={() => act('approve')}>
                      Aprobă mesajul și traseele
                    </button>
                    {alert.decision === 'pending' && (
                      <button className="btn btn-secondary" disabled={deciding} onClick={() => act('reject')}>
                        Respinge
                      </button>
                    )}
                  </div>
                )}
                <div className="proposal">
                  {alert.plan.split.length > 0 && (
                    <p className="muted small">
                      Distribuție propusă · {alert.plan.split.map(({ id, share }) =>
                        `${zoneById(id).short} ${Math.round(share * 100)}%`
                      ).join(' · ')}
                    </p>
                  )}
                  <span className="eyebrow">Alternative pe vibe</span>
                  <ul className="recs">
                    {VIBES.map((v) => {
                      const rec = state.recs.find((r) => r.vibe === v.id);
                      const option = rec && OPTIONS.find((o) => o.id === rec.optionId);
                      return (
                        <li key={v.id}>
                          <strong>{v.label}:</strong>{' '}
                          {rec && option ? (
                            <>
                              {option.name} · {zoneById(option.zoneId).name}
                              <span className="muted"> {rec.source === 'ai' ? '(AI)' : '(reguli)'}</span>
                            </>
                          ) : (
                            'fără alternativă liberă'
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </>
            )}
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Ofertă sponsor · demo</h2>
              <span className="tag">{OFFER_TAG[offer.status]}</span>
            </div>
            <p>
              <strong>{SPONSOR.name}</strong> · {SPONSOR.title} · {zoneById(SPONSOR.zoneId).name}{' '}
              <StatusChip status={partners.status} />
            </p>
            {offer.status === 'paused_auto' && (
              <p className="banner banner-warn">{offer.pausedReason} Codurile existente rămân valabile.</p>
            )}
            <div className="actions">
              <button
                className={`btn ${offer.status === 'active' ? 'btn-secondary' : 'btn-primary'}`}
                aria-pressed={offer.status === 'active'}
                onClick={() => act('offer', { on: offer.status !== 'active' })}
              >
                {offer.status === 'active' ? 'Oprește oferta' : 'Pornește oferta'}
              </button>
            </div>
            <h3>
              Coduri: {state.claims.length} revendicate, {scanned} scanate
            </h3>
            {state.claims.length > 0 && (
              <table className="zones">
                <thead>
                  <tr>
                    <th>Cod</th>
                    <th>Revendicat</th>
                    <th>Scanat</th>
                  </tr>
                </thead>
                <tbody>
                  {state.claims.map((c) => (
                    <tr key={c.code}>
                      <td className="code">{c.code}</td>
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
                state.log.slice(0, 8).map((l, i) => (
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
              Scanează ca să urmărești simularea pe telefon. {state.participants} participanți conectați.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
