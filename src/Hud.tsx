// HUD-ul simulării pe zile: bara cu cele patru secțiuni, seara și comutatorul „Fără FLOW / Cu FLOW”, ceasul comun,
// încărcarea rulării (10a A2).
import { useEffect, useState } from 'react';
import type { SimRun } from '../server/daysim';
import { SCENARIOS, DAYS, STEPS, clockOf, dayOf } from '../shared/world';
import { call } from './api';
import { SimBadge } from './components/Status';
import { DayOps, DayUser, type JackpotStop, type Sos } from './sim/DayViews';
import { MethodPage, SimPage, type SimStatus } from './sim/SimPage';
import { useFlowState } from './useFlowState';

type Section = 'sim' | 'ops' | 'user' | 'method';
const TABS: { id: Section; path: string; label: string }[] = [
  { id: 'sim', path: '/', label: 'Comparație' },
  { id: 'ops', path: '/ops', label: 'Operator' },
  { id: 'user', path: '/user', label: 'Telefon' },
  { id: 'method', path: '/metoda', label: 'Metodă' },
];
const tabOf = (path: string): Section =>
  path.startsWith('/ops') ? 'ops' : path.startsWith('/user') ? 'user' : path.startsWith('/metoda') ? 'method' : 'sim';
const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

export function Hud() {
  const [tab, setTab] = useState<Section>(() => tabOf(location.pathname));
  const [day, setDay] = useState(0);
  const [step, setStep] = useState(72);
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState<SimRun | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sos, setSos] = useState<Sos | null>(null);
  const [jackpotStop, setJackpotStop] = useState<JackpotStop | null>(null);
  const { state: status } = useFlowState<SimStatus>('/api/sim');
  const runId = status?.runId ?? 0;
  const busy = status?.busy ?? false;
  const { scenario: pair, flow } = DAYS[day];

  // Înapoi / Înainte recitesc secțiunea din adresă.
  useEffect(() => {
    const onPop = () => setTab(tabOf(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (t: (typeof TABS)[number]) => {
    history.pushState(null, '', t.path + location.search);
    setTab(t.id);
  };

  // Rularea se cere când apare un runId și din nou când busy se schimbă (s-au terminat rulările cu alt hazard).
  useEffect(() => {
    if (!runId) return;
    call<SimRun | null>('/api/sim/run')
      .then((r) => r && setRun(r))
      .catch((e: Error) => setNotice(e.message));
  }, [runId, busy]);

  // Ceasul sare la pasul cu cei mai mulți oameni: la prima rulare, la un runId nou și când se schimbă seara.
  // Între „Fără FLOW” și „Cu FLOW” ora rămâne pe loc, ca să se compare același moment.
  const loadedId = run ? runId : 0;
  useEffect(() => {
    if (!run) return;
    const totals = run.days[day].areaSeries.map(sum);
    let peak = 0;
    for (let s = 1; s < totals.length; s++) if (totals[s] > totals[peak]) peak = s;
    setStep(peak);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedId, pair]);

  // Redarea: un pas la 350 ms, în buclă.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((s) => (s + 1) % STEPS), 350);
    return () => clearInterval(id);
  }, [playing]);

  // Pe Vercel (static) demo-ul live e pe aceeași adresă, la /live (abatere voită de la 04 §9).
  const liveHref =
    status && (status.static || status.livePort !== 0)
      ? status.static
        ? `/live${location.search}`
        : `http://${location.hostname}:${status.livePort}/${location.search}`
      : null;

  const dock = run && (
    <div className="fx-playback fx-glass">
      <button type="button" className="fx-round" aria-label={playing ? 'Pauză' : 'Redă seara'} onClick={() => setPlaying(!playing)}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          {playing ? <path d="M6 4.5h3v11H6zM11 4.5h3v11h-3z" /> : <path d="M6.5 4.2v11.6L16 10z" />}
        </svg>
      </button>
      <strong className="fx-clock">{clockOf(step)}</strong>
      <label className="fx-time">
        <span className="sr-only">Ora serii</span>
        <span className="fx-ends" aria-hidden="true">
          <span>{clockOf(0)}</span>
          <span>{clockOf(STEPS)}</span>
        </span>
        <input type="range" min={0} max={STEPS - 1} step={1} value={step} onChange={(e) => setStep(Number(e.target.value))} />
      </label>
      <span className="fx-people">{nf(sum(run.days[day].areaSeries[step]))} oameni în stațiune</span>
    </div>
  );

  return (
    <>
      <nav className="hud" aria-label="Secțiuni FLOW">
        <span className="wordmark">FLOW</span>
        <div className="hud-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={t.id === tab ? 'active' : undefined}
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => go(t)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {run && (
          <div className="hud-eve">
            <label>
              <span className="sr-only">Seara</span>
              <select value={pair} onChange={(e) => setDay(dayOf(Number(e.target.value), flow))}>
                {SCENARIOS.map((s, i) => (
                  <option key={s.id} value={i}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="fx-seg" role="group" aria-label="Aceeași seară, fără FLOW sau cu FLOW">
              <button type="button" aria-pressed={!flow} onClick={() => setDay(dayOf(pair, false))}>
                Fără FLOW
              </button>
              <button type="button" aria-pressed={flow} onClick={() => setDay(dayOf(pair, true))}>
                Cu FLOW
              </button>
            </div>
          </div>
        )}
        <SimBadge text="TOTUL ESTE SIMULAT" />
      </nav>
      {tab === 'sim' ? (
        <SimPage status={status} run={run} runId={runId} day={day} setDay={setDay} step={step} notice={notice} dock={dock} />
      ) : !run ? (
        <main className="o-gate muted">Se calculează serile simulate…</main>
      ) : tab === 'ops' ? (
        <DayOps
          run={run}
          day={day}
          step={step}
          sos={sos}
          setSos={setSos}
          jackpotStop={jackpotStop}
          setJackpotStop={setJackpotStop}
          dock={dock}
          liveHref={liveHref}
        />
      ) : tab === 'user' ? (
        <>
          <DayUser run={run} day={day} step={step} sos={sos} setSos={setSos} jackpotStop={jackpotStop} setDay={setDay} />
          <div className="fx-dock-fixed">{dock}</div>
        </>
      ) : (
        <MethodPage run={run} day={day} />
      )}
    </>
  );
}
