import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
// CSS-ul Leaflet întâi, înaintea stilurilor proprii (11 §0.2): paginile se încarcă separat, deci nu mai intră prin ele.
import 'leaflet/dist/leaflet.css';
import '@fontsource-variable/geist';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/permanent-marker/latin-400.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/participant.css';
import { isParticipantPath } from '../shared/routes';

// Fiecare pagină în pachetul ei (etapa 2 a optimizării): telefonul nu mai descarcă HUD-ul și operatorul.
const Hud = lazy(() => import('./Hud').then((m) => ({ default: m.Hud })));
const OpsDashboard = lazy(() => import('./ops/OpsDashboard').then((m) => ({ default: m.OpsDashboard })));
const ParticipantApp = lazy(() => import('./participant/ParticipantApp').then((m) => ({ default: m.ParticipantApp })));
const VisionPage = lazy(() => import('./VisionPage').then((m) => ({ default: m.VisionPage })));

// Semnul de navigare din tastatură (04 §4): inelul de focus apare doar cu data-kbd.
const root = document.documentElement;
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' || e.key.startsWith('Arrow')) root.setAttribute('data-kbd', '');
});
window.addEventListener('pointerdown', () => root.removeAttribute('data-kbd'), true);

// Aplicația aleasă depinde doar de cale (04 §3).
const path = window.location.pathname;
const app = isParticipantPath(path) ? 'participant' : path === '/live' ? 'live' : path === '/vision' ? 'vision' : 'hud';
// Pe body: clasa „participant” pe /p, altfel „ops” (și operatorul live, și HUD-ul).
document.body.classList.add(app === 'participant' ? 'participant' : 'ops');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      {app === 'live' ? (
        <OpsDashboard />
      ) : app === 'participant' ? (
        <ParticipantApp />
      ) : app === 'vision' ? (
        <VisionPage />
      ) : (
        <Hud />
      )}
    </Suspense>
  </StrictMode>,
);
