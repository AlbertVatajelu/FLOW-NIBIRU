// Forma și cipul stării, insigna „SIMULAT” (10b §2.8). Forma spune starea și fără culoare.
import { STATUS_LABEL } from '../../shared/rules';
import type { Status } from '../../shared/types';

export function StatusShape({ status, x, y, size = 4 }: { status: Status; x: number; y: number; size?: number }) {
  const h = size / 2;
  if (status === 'liber') return <circle className="shape shape-liber" cx={x} cy={y} r={h} />;
  if (status === 'aglomerat') {
    return (
      <polygon className="shape shape-aglomerat" points={`${x},${y - h} ${x + h},${y + h} ${x - h},${y + h}`} />
    );
  }
  const w = 0.14 * size;
  return (
    <g>
      <rect className="shape shape-foarte" x={x - h} y={y - h} width={size} height={size} rx={0.15 * size} />
      <rect className="shape-mark" x={x - w / 2} y={y - 0.62 * h} width={w} height={0.42 * size} />
      <rect className="shape-mark" x={x - w / 2} y={y + 0.36 * h} width={w} height={w} />
    </g>
  );
}

// `bare`: doar forma; cuvântul rămâne pentru cititoarele de ecran și la trecerea cu mouse-ul.
export function StatusChip({ status, bare }: { status: Status; bare?: boolean }) {
  return (
    <span className={`chip chip-${status}`} title={bare ? STATUS_LABEL[status] : undefined}>
      <svg width="14" height="14" viewBox="-3 -3 6 6" aria-hidden="true">
        <StatusShape status={status} x={0} y={0} size={5} />
      </svg>
      {bare ? <span className="sr-only">{STATUS_LABEL[status]}</span> : STATUS_LABEL[status]}
    </span>
  );
}

export function SimBadge({ text = 'SIMULAT' }: { text?: string }) {
  return (
    <span className="sim-badge" title="Toate valorile sunt simulate pentru demo">
      {text}
    </span>
  );
}
