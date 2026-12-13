// Comutatorul 2D / 3D / AR peste hărțile FLOW. 3D și AR sunt FLOW Vision (src/vision/), încărcat doar la cerere.
// Cifrele vin doar din shared/vision.ts: adevărul zilei în Simulare, estimarea FLOW în rest (fără A/B și fără fluxuri).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SimRun } from '../../server/daysim';
import type { VisionLive } from '../../server/liveDay';
import { DAYS, SCENARIOS, dayOf } from '../../shared/world';
import { call, opsKey } from '../api';

type Api = typeof import('../vision/integration/public-api');
type Conv = typeof import('../../shared/vision');
type Handle = import('../vision/integration/public-api').FlowVisionHandle;
type Options = import('../vision/integration/public-api').FlowVisionOptions;
type Input = Parameters<Conv['toReplayBundle']>[0];

// HUD: o zi din rularea comună, la pasul ceasului comun. Live: ce a văzut FLOW, la ultimul pas; alertele doar cu cheia.
export type DaySource = { live?: false; run: SimRun; day: number; step: number; estimate?: boolean; alerts?: boolean };
export type VisionSource = DaySource | { live: true; ops?: boolean };
export type VisionMode = '3d' | 'ar';

const NOTICE = 'SIMULAT: cifrele vin din simularea FLOW pe zile, nu din observații.';
const EST_NOTICE = 'SIMULAT: ce vede FLOW (estimarea din senzori), aceleași cifre ca pe harta 2D.';
const NO_FLOWS = 'Fluxurile între zone apar doar în Simulare, pe adevărul zilei. Aici harta arată estimarea FLOW.';
const POLL_MS = 5000;

function dayInput(V: Conv, s: DaySource): Input {
  const d = s.run.days[s.day];
  const pair = DAYS[s.day].scenario;
  const dA = s.run.days[dayOf(pair, false)];
  const dB = s.run.days[dayOf(pair, true)];
  const seen = V.seenOf(d);
  return {
    scenario: { id: d.scenario.id, title: d.scenario.title, date: d.scenario.date },
    seed: s.run.config.seed,
    people: d.people,
    notice: s.estimate ? EST_NOTICE : NOTICE,
    // estimarea: aceeași serie în A și B (varianta rămâne B), ca adevărul să nu intre deloc în pachet
    runs: s.estimate
      ? [{ variant: 'A', occ: seen, alerts: [] }, { variant: 'B', occ: seen, alerts: s.alerts ? d.alerts : [] }]
      : [V.runOf('A', V.truthOf(dA), dA), V.runOf('B', V.truthOf(dB), dB)],
  };
}

function liveInput(v: VisionLive): Input {
  const sc = SCENARIOS[v.scenario];
  return {
    scenario: { id: sc.id, title: sc.title, date: sc.date },
    seed: v.seed,
    people: v.people,
    notice: EST_NOTICE,
    runs: [{ variant: 'A', occ: v.seen, alerts: [] }, { variant: 'B', occ: v.seen, alerts: v.alerts }],
  };
}

// Fluxurile zilei, doar în Simulare: /api/sim/mobility/k (od nu pleacă în /api/sim/run).
function flowsOf(V: Conv, s: DaySource): NonNullable<Options['mobility']> {
  const m: NonNullable<Options['mobility']> = {
    lastError: null,
    async get(variant, seed) {
      const k = dayOf(DAYS[s.day].scenario, variant === 'B');
      try {
        const od = await call<number[][] | null>(`/api/sim/mobility/${k}`);
        const r = od ? V.toMobility({ variant, occ: [], alerts: s.run.days[k].alerts, od }, seed) : null;
        m.lastError = r ? null : 'Fluxurile nu sunt gata.';
        return r;
      } catch (e) {
        m.lastError = (e as Error).message;
        return null;
      }
    },
  };
  return m;
}
const noFlows: NonNullable<Options['mobility']> = { lastError: NO_FLOWS, get: async () => null };

interface ViewProps {
  source: VisionSource;
  mode: VisionMode;
  noQR?: boolean;
  // pagina /vision: în Simulare, bara de timp a lui Vision (nu ceasul HUD-ului)
  free?: boolean;
  start?: Pick<Options, 'initialStep' | 'initialVariant' | 'initialZone' | 'initialLayers'>;
}

export function VisionView({ source, mode, noQR, free, start }: ViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const fv = useRef<Handle | null>(null);
  const src = useRef(source);
  src.current = source;
  const [msg, setMsg] = useState<string | null>('Se încarcă harta 3D…');

  const day = source.live ? null : source;
  // ziua fără FLOW e varianta A și în estimare (acolo A = ce vede FLOW, fără alerte)
  const variant = day && !day.run.days[day.day].flow ? 'A' : 'B';
  // Pachetul se reface doar la schimbarea perechii de zile (adevărul) sau a zilei (estimarea); pasul și varianta, pe loc.
  const dataKey = source.live
    ? `live|${source.ops ? 1 : 0}`
    : `${DAYS[source.day].scenario}|${source.estimate ? `${source.day}|${source.alerts ? 1 : 0}` : 'AB'}|${source.run.tookMs}`;

  useEffect(() => {
    let dead = false;
    let h: Handle | null = null;
    let timer: number | undefined;
    const fail = (e: unknown) => void (!dead && setMsg(`Harta 3D nu a pornit: ${(e as Error).message}`));

    const create = async (api: Api, V: Conv, input: Input, extra: Options) => {
      const provider = await api.ReplayDataProvider.fromBundle(await V.toReplayBundle(input));
      if (dead || !box.current) return null;
      h?.destroy();
      fv.current = null;
      h = api.createFlowVision(box.current, {
        assetBaseUrl: '/flow-vision/',
        dataProvider: provider,
        initialMode: mode,
        initialSeed: input.seed,
        initialZone: null,
        intro: false,
        noQR,
        onError: fail,
        ...start,
        ...extra,
      });
      await h.ready;
      if (dead) return null;
      fv.current = h;
      setMsg(null);
      return provider;
    };

    (async () => {
      const [api, V] = await Promise.all([import('../vision/integration/public-api'), import('../../shared/vision')]);
      if (dead) return;
      const s = src.current;
      if (!s.live) {
        const est = !!s.estimate;
        await create(api, V, dayInput(V, s), {
          controlled: !free,
          estimate: est,
          noAlerts: est && !s.alerts,
          badge: est ? 'SIMULAT · estimarea FLOW' : 'SIMULAT',
          mobility: est ? noFlows : flowsOf(V, s),
          share: { path: '/vision', extra: est ? { day: String(s.day), est: '1' } : { day: String(s.day) } },
          initialVariant: free ? (start?.initialVariant ?? variant) : variant,
          initialStep: free ? (start?.initialStep ?? s.step) : s.step,
        });
        // pasul s-a putut muta cât s-a încărcat modulul
        const now = src.current;
        if (!now.live && !free) fv.current?.setStep(now.step);
        return;
      }
      let scen = -1;
      let known = 0;
      const poll = async () => {
        const v = await call<VisionLive>(s.ops ? '/api/ops/vision' : '/api/vision', undefined, s.ops ? opsKey() : null);
        if (dead) return;
        const n = v.seen.length;
        if (!n) {
          h?.destroy();
          h = fv.current = null;
          scen = -1;
          known = 0;
          setMsg('Demo-ul live nu a pornit: harta 3D apare după Start.');
          return;
        }
        if (v.scenario === scen && n === known) return;
        const input = liveInput(v);
        if (v.scenario !== scen || !h) {
          const p = await create(api, V, input, {
            controlled: true,
            estimate: true,
            noAlerts: !s.ops,
            live: true,
            badge: 'LIVE · SIMULAT',
            mobility: noFlows,
            share: { path: '/vision', extra: { live: '1' } },
            initialVariant: 'B',
            initialStep: n - 1,
          });
          if (!p || !h) return;
          h.updateData(p, n);
        } else {
          const p = await api.ReplayDataProvider.fromBundle(await V.toReplayBundle(input));
          if (dead || !h) return;
          h.updateData(p, n);
          h.setStep(n - 1);
        }
        scen = v.scenario;
        known = n;
      };
      const loop = async () => {
        try {
          await poll();
        } catch (e) {
          if (!h) fail(e); // o cerere picată în timpul zilei lasă harta la ultimul pas primit
        }
        if (!dead) timer = window.setTimeout(loop, POLL_MS);
      };
      await loop();
    })().catch(fail);

    return () => {
      dead = true;
      window.clearTimeout(timer);
      h?.destroy();
      fv.current = null;
    };
    // mode, noQR, free și start rămân aceleași cât e montată vederea (MapSwitch o remontează la schimbarea modului)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey]);

  const step = day?.step;
  useEffect(() => {
    if (!free && step !== undefined) fv.current?.setStep(step);
  }, [step, free]);
  useEffect(() => {
    fv.current?.setVariant(variant);
  }, [variant]);

  return (
    <>
      <div ref={box} className="vz-view" />
      {msg && <p className="vz-msg">{msg}</p>}
    </>
  );
}

interface SwitchProps {
  source: VisionSource;
  // telefonul (din HUD sau /p): 3D-ul se deschide pe tot ecranul, fără QR (pagina e deja pe telefon)
  phone?: boolean;
  noQR?: boolean;
  // fără comutator (ex. telefonul în ziua fără FLOW: harta 2D nu arată aglomerația, deci nici 3D-ul)
  off?: boolean;
  children: ReactNode;
}

export function MapSwitch({ source, phone, noQR, off, children }: SwitchProps) {
  const [mode, setMode] = useState<'2d' | VisionMode>('2d');
  const [full, setFull] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  if (off) return children;
  // Un container îngust pe ecran lat se deschide pe tot ecranul: CSS-ul lui Vision se uită la fereastră, codul lui la
  // container (≤ 760 px = telefon), iar altfel bara lui de sus se suprapune.
  const pick = (m: '2d' | VisionMode) => {
    const w = bar.current?.parentElement?.clientWidth ?? 0;
    setFull(!!phone || (w <= 760 && window.innerWidth > 760));
    setMode(m);
  };
  return (
    <>
      <div ref={bar} className="vz-switch" role="group" aria-label="Harta: 2D, 3D sau AR">
        {(['2d', '3d', 'ar'] as const).map((m) => (
          <button key={m} type="button" className="vz-btn" aria-pressed={mode === m} onClick={() => pick(m)}>
            {m.toUpperCase()}
          </button>
        ))}
      </div>
      {mode === '2d' ? (
        children
      ) : (
        <div className={full ? 'vz-stage vz-full' : 'vz-stage'}>
          <VisionView key={mode} source={source} mode={mode} noQR={noQR || phone} />
          {full && (
            <button type="button" className="btn btn-small btn-secondary vz-close" onClick={() => setMode('2d')}>
              Înapoi la harta 2D
            </button>
          )}
        </div>
      )}
    </>
  );
}
