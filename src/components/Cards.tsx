// Rezultatele scenariului și codul QR (10b §2.7–§2.8).
import { QRCodeSVG } from 'qrcode.react';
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
        <div className={`bar-fill${value >= THRESHOLDS.foarte ? ' bar-over' : ''}`} style={{ width: `${value}%` }} />
        <div className="bar-threshold" style={{ left: `${THRESHOLDS.foarte}%` }} />
      </div>
    </div>
  );
}

export function ResultsCard({ results }: { results: Results }) {
  return (
    <section className="card results">
      <div className="card-head">
        <h2>Rezultatele scenariului</h2>
        <SimBadge />
      </div>
      {results.decision === 'approved' ? (
        <>
          <Bar label="Vârf la Center Stage, cu intervenție" value={results.peakWith} />
          <Bar label="Același scenariu, fără intervenție" value={results.peakWithout} />
        </>
      ) : (
        <Bar label="Vârf la Center Stage, fără intervenție" value={results.peakWith} />
      )}
      <p className="muted small">Linia marchează pragul demo „Foarte aglomerat” (85%).</p>
      <dl className="stats">
        <div>
          <dt>Au urmat recomandarea</dt>
          <dd>{results.followed}</dd>
        </div>
        <div>
          <dt>Coduri revendicate</dt>
          <dd>{results.claimed}</dd>
        </div>
        <div>
          <dt>Coduri scanate</dt>
          <dd>{results.scanned}</dd>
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
