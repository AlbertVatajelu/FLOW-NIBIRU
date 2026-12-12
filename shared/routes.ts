// Regula pe porturi (04 §3): fiecare adresă își servește doar paginile și datele ei.

export type PortVerdict =
  | { action: 'next' }
  | { action: 'deny'; error: string }
  | { action: 'redirect'; to: string } // pe aceeași adresă
  | { action: 'livePort' }; // aceeași cale, pe portul live

export const DENY_ON_LIVE = 'Simularea pe zile este pe adresa HUD-ului.';
export const DENY_ON_HUD = 'Demo-ul live este pe adresa lui.';

export function isParticipantPath(path: string): boolean {
  return path === '/p' || path.startsWith('/p/');
}

export function isSimApi(path: string): boolean {
  return path.startsWith('/api/sim') || path === '/api/ops/sim/run';
}

export function portRule(path: string, live: boolean): PortVerdict {
  if (path.startsWith('/api/')) {
    const sim = isSimApi(path);
    if (sim && live) return { action: 'deny', error: DENY_ON_LIVE };
    if (!sim && !live) return { action: 'deny', error: DENY_ON_HUD };
    return { action: 'next' };
  }
  if (live) {
    if (path === '/' || path === '/ops' || path === '/user') return { action: 'redirect', to: '/live' };
    return { action: 'next' };
  }
  if (isParticipantPath(path) || path === '/live') return { action: 'livePort' };
  return { action: 'next' };
}
