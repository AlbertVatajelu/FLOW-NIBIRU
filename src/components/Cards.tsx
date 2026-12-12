// Rezultatele scenariului și codul QR (10b §2.7–§2.8).
import { QRCodeSVG } from 'qrcode.react';
import { zoneById } from '../../shared/fixture';
import { THRESHOLDS } from '../../shared/rules';
import type { Results } from '../../shared/types';
import { SimBadge } from './Status';

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar-row">
      <div className="bar-label">
        <span>{label}</span>
        <strong>{value}%</strong>
      </div>
      <div className="bar-track">
        <div className={`bar-fill${value >= THRESHOLDS.foarte ? ' bar-over' : ''}`} style={{ width: `${Math.min(value, 100)}%` }} />
        <div className="bar-threshold" style={{ left: `${THRESHOLDS.foarte}%` }} />
      </div>
    </div>
  );
}

// Vârful fiecărei zone cu alertă, de la preluare: rularea live față de aceeași zi fără FLOW (același motor).
export function ResultsCard({ results }: { results: Results }) {
  return (
    <section className="card results">
      <div className="card-head">
        <h2>Rezultatele serii</h2>
        <SimBadge />
      </div>
      <p className="muted small">
        {results.from}–{results.to} · vârful în zonele cu alertă, cu FLOW (deciziile tale) și în aceeași seară fără FLOW.
      </p>
      {results.rows.length === 0 ? (
        <p className="muted">Nicio alertă de la preluare.</p>
      ) : (
        results.rows.map((r) => (
          <div key={r.zoneId}>
            <Bar label={`${zoneById(r.zoneId).name}, cu FLOW`} value={r.with} />
            <Bar label="Aceeași seară, fără FLOW" value={r.without} />
          </div>
        ))
      )}
      <p className="muted small">Linia marchează pragul „Foarte aglomerat” (85%).</p>
      <dl className="stats">
        <div>
          <dt>Alerte aprobate · respinse</dt>
          <dd>
            {results.approved} · {results.rejected}
          </dd>
        </div>
        <div>
          <dt>Au urmat recomandarea</dt>
          <dd>{results.followed}</dd>
        </div>
        <div>
          <dt>Coduri revendicate · scanate</dt>
          <dd>
            {results.claimed} · {results.scanned}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function QrCard({ value, caption, size = 168 }: { value: string; caption: string; size?: number }) {
  return (
    <div className="qr">
      <div className="qr-box">
        <QRCodeSVG value={value} size={size} marginSize={2} />
      </div>
      <p className="qr-caption">{caption}</p>
    </div>
  );
}
