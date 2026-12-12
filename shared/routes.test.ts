import { describe, expect, it } from 'vitest';
import { DENY_ON_HUD, DENY_ON_LIVE, isParticipantPath, portRule } from './routes';

const HUD = false;
const LIVE = true;

describe('adresele (15 a2)', () => {
  it('8. fiecare adresă își servește doar paginile și datele ei', () => {
    for (const p of ['/', '/ops', '/api/sim/run', '/api/ops/sim/run']) {
      expect(portRule(p, HUD)).toEqual({ action: 'next' });
    }
    for (const p of ['/api/state', '/api/ops/approve']) {
      expect(portRule(p, HUD)).toEqual({ action: 'deny', error: DENY_ON_HUD });
    }
    for (const p of ['/p', '/live']) {
      expect(portRule(p, HUD)).toEqual({ action: 'livePort' });
    }

    for (const p of ['/p', '/live', '/api/state']) {
      expect(portRule(p, LIVE)).toEqual({ action: 'next' });
    }
    for (const p of ['/api/sim', '/api/sim/run', '/api/ops/sim/run']) {
      expect(portRule(p, LIVE)).toEqual({ action: 'deny', error: DENY_ON_LIVE });
    }
    for (const p of ['/', '/ops', '/user']) {
      expect(portRule(p, LIVE)).toEqual({ action: 'redirect', to: '/live' });
    }
  });

  it('9. paginile de sub /p sunt pagini de participant', () => {
    for (const p of ['/p/harta', '/p/oferte', '/p/info', '/p/poveste']) {
      expect(isParticipantPath(p)).toBe(true);
      expect(portRule(p, HUD)).toEqual({ action: 'livePort' });
      expect(portRule(p, LIVE)).toEqual({ action: 'next' });
    }
    for (const p of ['/poveste', '/pp', '/live', '/']) {
      expect(isParticipantPath(p)).toBe(false);
    }
  });
});
