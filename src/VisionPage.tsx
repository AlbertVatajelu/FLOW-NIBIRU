// Pagina /vision: harta 3D (FLOW Vision) pe tot ecranul, deschisă din codul QR. ?day=k (o zi din Simulare; cu est=1,
// estimarea FLOW) sau ?live=1 (demo-ul live); restul parametrilor (pasul, varianta, zona, straturile) sunt ai lui Vision.
import { useEffect, useState } from 'react';
import type { SimRun } from '../server/daysim';
import { DAYS } from '../shared/world';
import { call } from './api';
import { VisionView } from './components/MapSwitch';
import { parseShareParams } from './vision/core/share-link';

const q = new URLSearchParams(location.search);
const { initialMode, initialStep, initialVariant, initialZone, initialLayers } = parseShareParams(q);
const start = { initialStep, initialVariant, initialZone, initialLayers };
const mode = initialMode === 'ar' ? 'ar' : '3d';
const live = q.get('live') === '1';
const day = Number(q.get('day'));
const est = q.get('est') === '1';

export function VisionPage() {
  const [run, setRun] = useState<SimRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (live) return;
    if (!Number.isInteger(day) || !DAYS[day]) return void setError('Link necunoscut: lipsește ziua.');
    call<SimRun | null>('/api/sim/run').then(
      (r) => (r ? setRun(r) : setError('Simularea nu e gata încă. Reîncarcă pagina peste un minut.')),
      (e: Error) => setError(e.message),
    );
  }, []);

  return (
    <main className="vz-page">
      {live ? (
        <VisionView source={{ live: true }} mode={mode} />
      ) : run ? (
        // alertele operatorului nu pleacă pe telefon (R7): estimarea fără alerte
        <VisionView source={{ run, day, step: initialStep ?? 0, estimate: est }} mode={mode} free start={start} />
      ) : (
        <p className="vz-msg">{error ?? 'Se încarcă simularea…'}</p>
      )}
    </main>
  );
}
