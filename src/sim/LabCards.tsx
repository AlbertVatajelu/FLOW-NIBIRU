// Rezultatele din laboratorul de simulare (pachetul FLOW-logica v1), doar afișare: datele statice din labBalks.ts.
import { BALKS_BY_MODE, BALK_CHANNELS, type BalkChannel } from './labBalks';

const nf = (v: number) => new Intl.NumberFormat('ro-RO').format(v);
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
      <h2>De unde vin refuzurile la coadă</h2>
      <p className="muted small">
        Festival, 100.000 de oameni, media pe 5 rulări (semințele 2027–2031). Simulat; eșantion 20%, scalat: cifrele sunt
        aproximative. Canalul e decizia care l-a dus pe om la stand.
      </p>
      {BALKS_BY_MODE.map((m) => (
        <div className="bar-row lab-row" key={m.variant}>
          <div className="bar-label">
            <span>{m.label}</span>
            <strong>~{nf(total(m.balks))}</strong>
          </div>
          <div className="bar-track lab-stack" role="img" aria-label={`${m.label}: ~${nf(total(m.balks))} refuzuri`}>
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
              <td>{m.label}</td>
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
