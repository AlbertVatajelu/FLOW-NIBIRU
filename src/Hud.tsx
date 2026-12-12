// HUD-ul simulării pe zile (portul 3000): bara cu secțiunile, ceasul comun, încărcarea rulării (10a A2).
import { useEffect, useState } from 'react';
import type { SimConfig, SimRun } from '../server/daysim';
import { ALL_SCENARIOS, DAYS, STEPS, clockOf } from '../shared/world';
import { call, opsKey } from './api';
import { SimBadge } from './components/Status';
import { DayOps, DayUser, type JackpotStop, type Sos } from './sim/DayViews';
import { SimPage, type SimStatus } from './sim/SimPage';
import { useFlowState } from './useFlowState';

type Section = 'sim' | 'ops' | 'user';
const TABS: { id: Section; path: string; label: string }[] = [
  { id: 'sim', path: '/', label: 'Simulare' },
  { id: 'ops', path: '/ops', label: 'Operator' },
  { id: 'user', path: '/user', label: 'Utilizator' },
];
const tabOf = (path: string): Section => (path.startsWith('/ops') ? 'ops' : path.startsWith('/user') ? 'user' : 'sim');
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

  // Ceasul sare la pasul cu cei mai mulți oameni: la prima rulare, la un runId nou și la orice schimbare a zilei.
  const loadedId = run ? runId : 0;
  useEffect(() => {
    if (!run) return;
    const totals = run.days[day].areaSeries.map(sum);
    let peak = 0;
    for (let s = 1; s < totals.length; s++) if (totals[s] > totals[peak]) peak = s;
    setStep(peak);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedId, day]);

  // Redarea: un pas la 350 ms, în buclă.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((s) => (s + 1) % STEPS), 350);
    return () => clearInterval(id);
  }, [playing]);

  const startRun = async (config: SimConfig) => {
    if (status?.static) {
      setNotice(
        'Aici se vede doar rularea cu setările implicite, calculată la publicare. Pentru alte setări, rulează FLOW pe laptop (npm run dev).',
      );
      return;
    }
    try {
      await call('/api/ops/sim/run', { config }, opsKey());
      setNotice(null);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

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
        <SimBadge text="TOTUL ESTE SIMULAT" />
        {/* Pe Vercel (static) demo-ul live e pe aceeași adresă, la /live (abatere voită de la 04 §9). */}
        {status && (status.static || status.livePort !== 0) && (
          <a
            className="btn btn-ghost btn-small"
            href={
              status.static
                ? `/live${location.search}`
                : `http://${location.hostname}:${status.livePort}/${location.search}`
            }
            target="_blank"
            rel="noreferrer"
          >
            Demo live ↗
          </a>
        )}
        {run && (
          <div className="hud-clock">
            <label>
              <span className="sr-only">Ziua</span>
              <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {DAYS.map((x, i) => (
                  <option key={i} value={i}>
                    Ziua {i + 1} · {x.flow ? 'cu FLOW' : 'fără FLOW'} · {ALL_SCENARIOS[x.scenario].title}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-ghost btn-small" onClick={() => setPlaying(!playing)}>
              {playing ? 'Pauză' : 'Redă ziua'}
            </button>
            <label className="hud-time">
              Ora {clockOf(step)} · {nf(sum(run.days[day].areaSeries[step]))} oameni
              <input type="range" min={0} max={STEPS - 1} step={1} value={step} onChange={(e) => setStep(Number(e.target.value))} />
            </label>
          </div>
        )}
      </nav>
      {tab === 'sim' ? (
        <SimPage
          status={status}
          run={run}
          runId={runId}
          day={day}
          setDay={setDay}
          step={step}
          notice={notice}
          startRun={startRun}
        />
      ) : !run ? (
        <main className="o-gate muted">Se calculează zilele simulate…</main>
      ) : tab === 'ops' ? (
        <DayOps
          run={run}
          day={day}
          step={step}
          sos={sos}
          setSos={setSos}
          jackpotStop={jackpotStop}
          setJackpotStop={setJackpotStop}
        />
      ) : (
        <DayUser run={run} day={day} step={step} sos={sos} setSos={setSos} jackpotStop={jackpotStop} setDay={setDay} />
      )}
    </>
  );
}
