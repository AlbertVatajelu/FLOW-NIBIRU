// Rezultatele din laboratorul de simulare (pachetul FLOW-logica v1), doar afișare: datele statice din labBalks.ts
// și labConfirm.ts.
import { BALKS_BY_MODE, BALK_CHANNELS, type BalkChannel } from './labBalks';
import { CONFIRM_1, CONFIRM_SEEDS, type Interval } from './labConfirm';
import { MODES_2027 } from './labModes';

// Etichetele din seturile istorice se referă la versiunile de la data experimentului.
function labLabel({ variant, label }: { variant: string; label: string }) {
  if (variant === 'B') return 'FLOW de referință (aceeași categorie)';
  if (variant === 'F210C-b2') return 'Bonus de categorie β = 2';
  return label;
}

const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);
const pct = (v: number) => `${v > 0 ? '+' : ''}${nf(Math.round(v * 10) / 10)}%`;
const SCENARIO_NAME: Record<string, string> = {
  festival: 'Festival',
  promenada: 'Promenadă',
  rock: 'Rock',
  headliner: 'Headliner',
};

// 01 · Cele 3 moduri ale sugestiilor pe aceeași zi (sămânța 2027), față de aceeași zi fără FLOW.
export function ModesCard({ scenario }: { scenario: string }) {
  const rows = MODES_2027.filter((r) => r.scenario === scenario);
  const A = rows.find((r) => r.variant === 'A');
  const B = rows.find((r) => r.variant === 'B');
  if (!A || !B) return null;
  const vs = (a: number, b: number) => pct(((b - a) / a) * 100);
  return (
    <div className="card">
      <h2>Laborator · Trei moduri de recomandare</h2>
      <p className="muted small">
        Experiment separat de configurarea selectată · 100.000 de participanți virtuali · sămânța 2027.
        Aglomerația și refuzurile se compară cu ziua fără FLOW, iar vânzările cu FLOW de referință.
      </p>
      <table className="zones">
        <thead>
          <tr>
            <th>Mod</th>
            <th className="num">Persoane-minute foarte aglomerat</th>
            <th className="num">Refuzuri la coadă</th>
            <th className="num">Vânzări (lei)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.variant}>
              <td>{labLabel(r)}</td>
              <td className="num">
                {nf(r.crowdedPersonMin)}
                {r !== A && <span className="muted small"> {vs(A.crowdedPersonMin, r.crowdedPersonMin)}</span>}
              </td>
              <td className="num">
                {nf(r.balked)}
                {r !== A && <span className="muted small"> {vs(A.balked, r.balked)}</span>}
              </td>
              <td className="num">
                {nf(r.revenue)}
                {r !== A && r !== B && <span className="muted small"> {vs(B.revenue, r.revenue)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 04 · Media și IC 95% în experimentul cu bonus de categorie. Linia 0 corespunde zilei fără FLOW.
export function ValidatedCard() {
  const rows = (pick: (v: (typeof CONFIRM_1)[number]['variants'][number]) => Interval) => {
    const all = CONFIRM_1.flatMap((s) => s.variants.map(pick));
    const lo = Math.min(0, ...all.map((x) => x.ci95[0]));
    const hi = Math.max(0, ...all.map((x) => x.ci95[1]));
    return { lo: lo - (hi - lo) * 0.05, hi: hi + (hi - lo) * 0.05 };
  };
  const metrics = [
    { title: 'Timp în zone foarte aglomerate', pick: (v: (typeof CONFIRM_1)[number]['variants'][number]) => v.crowdedVsA },
    { title: 'Refuzuri la coadă', pick: (v: (typeof CONFIRM_1)[number]['variants'][number]) => v.balkedVsA },
  ];
  return (
    <div className="card">
      <h2>Laborator · Bonusul de categorie în {CONFIRM_SEEDS} rulări</h2>
      <p className="muted small">
        Experiment separat de configurarea selectată · 100.000 de participanți virtuali · {CONFIRM_SEEDS} rulări pe scenariu. Media
        diferenței față de aceeași zi fără FLOW, cu intervalul de 95%. 3 scenarii distincte (headliner = festival + plecarea
        de la 00:30).
      </p>
      <p className="lab-key muted small">
        <span className="lab-dot" style={{ background: 'var(--muted)' }} />
        FLOW de referință (aceeași categorie)
        <span className="lab-dot" style={{ background: 'var(--flow)' }} />
        bonus β = 2
      </p>
      {metrics.map((mt) => {
        const dom = rows(mt.pick);
        const x = (v: number) => ((v - dom.lo) / (dom.hi - dom.lo)) * 100;
        return (
          <div key={mt.title}>
            <h3>{mt.title}, față de ziua fără FLOW</h3>
            {CONFIRM_1.map((s) => (
              <div className="lab-ci" key={s.scenario}>
                <span>{SCENARIO_NAME[s.scenario] ?? s.scenario}</span>
                <svg viewBox="0 0 100 20" preserveAspectRatio="none" role="img" aria-label={`${SCENARIO_NAME[s.scenario] ?? s.scenario} · ${s.variants.map((v) => `${labLabel(v)} ${pct(mt.pick(v).mean)}`).join(', ')}`}>
                  <line x1={x(0)} x2={x(0)} y1={0} y2={20} className="lab-zero" />
                  {s.variants.map((v, k) => {
                    const it = mt.pick(v);
                    const y = 6 + k * 8;
                    const color = v.variant === 'B' ? 'var(--muted)' : 'var(--flow)';
                    return (
                      <g key={v.variant}>
                        <rect x={Math.min(x(0), x(it.mean))} width={Math.abs(x(it.mean) - x(0))} y={y - 2.5} height={5} fill={color} opacity={0.35} />
                        <line x1={x(it.ci95[0])} x2={x(it.ci95[1])} y1={y} y2={y} stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                        <line x1={x(it.mean)} x2={x(it.mean)} y1={y - 3} y2={y + 3} stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                      </g>
                    );
                  })}
                </svg>
                <span className="lab-ci-num">
                  {s.variants.map((v) => (
                    <span key={v.variant}>
                      {pct(mt.pick(v).mean)} [{pct(mt.pick(v).ci95[0])}; {pct(mt.pick(v).ci95[1])}]
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        );
      })}
      <p className="muted small">În acest experiment, variația vânzărilor cu FLOW de referință se încadrează în marja de ±1% față de ziua fără FLOW. Cu bonusul de categorie, vânzările scad cu aproximativ 1,5% față de FLOW de referință.</p>
    </div>
  );
}

const CHANNEL: Record<BalkChannel, { label: string; color: string }> = {
  'fara-aplicatie': { label: 'fără aplicație', color: 'var(--muted)' },
  'app-alegere-proprie': { label: 'alegere proprie', color: 'var(--aglomerat)' },
  'app-alternativa': { label: 'alternativă FLOW', color: 'var(--flow)' },
  'app-push': { label: 'alertă urmată', color: 'var(--purple)' },
  'app-oferta': { label: 'ofertă', color: 'var(--gold)' },
};

// 03 · De unde vin refuzurile la coadă: pe canalul deciziei care l-a dus pe om la stand, pentru fiecare mod al sugestiilor.
export function BalkChannelsCard() {
  const total = (b: Record<BalkChannel, number>) => BALK_CHANNELS.reduce((t, c) => t + b[c], 0);
  const max = Math.max(...BALKS_BY_MODE.map((m) => total(m.balks)));
  return (
    <div className="card">
      <h2>Laborator · De unde vin refuzurile la coadă</h2>
      <p className="muted small">
        Experiment separat de configurarea selectată · Festival · 100.000 de participanți virtuali.
        Media pe 5 rulări (semințele 2027–2031) este estimată dintr-un eșantion de 20%.
        Canalul indică ce decizie l-a adus pe participant la stand.
      </p>
      {BALKS_BY_MODE.map((m) => (
        <div className="bar-row lab-row" key={m.variant}>
          <div className="bar-label">
            <span>{labLabel(m)}</span>
            <strong>~{nf(total(m.balks))}</strong>
          </div>
          <div className="bar-track lab-stack" role="img" aria-label={`${labLabel(m)} · ~${nf(total(m.balks))} refuzuri`}>
            {BALK_CHANNELS.filter((c) => m.balks[c] > 0).map((c) => (
              <span key={c} style={{ width: `${(m.balks[c] / max) * 100}%`, background: CHANNEL[c].color }} />
            ))}
          </div>
        </div>
      ))}
      <table className="zones">
        <thead>
          <tr>
            <th>Mod</th>
            {BALK_CHANNELS.map((c) => (
              <th key={c} className="num">
                <span className="lab-dot" style={{ background: CHANNEL[c].color }} />
                {CHANNEL[c].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {BALKS_BY_MODE.map((m) => (
            <tr key={m.variant}>
              <td>{labLabel(m)}</td>
              {BALK_CHANNELS.map((c) => (
                <td key={c} className="num">
                  {m.balks[c] > 0 ? nf(m.balks[c]) : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
