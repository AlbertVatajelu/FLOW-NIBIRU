// Datele participantului și ajutoarele de drum (10b §1.4, §1.6).
import { useCallback, useState } from 'react';
import { M_PER_UNIT, WALK_M_PER_MIN, zoneById } from '../../shared/fixture';
import { snap, walk } from '../../shared/paths';
import type { Point, PublicState, RouteView, Vibe, ZoneId } from '../../shared/types';
import { call, participantId } from '../api';
import { useFlowState } from '../useFlowState';

// Starea vine prin polling doar cu pid-ul; după fiecare acțiune: notice = null sau mesajul erorii, apoi refresh.
export function useParticipant() {
  const pid = participantId();
  const { state, error, refresh } = useFlowState<PublicState>(`/api/state?pid=${encodeURIComponent(pid)}`);
  const [notice, setNotice] = useState<string | null>(null);

  const act = useCallback(
    async (path: string, body: object) => {
      try {
        await call(path, { pid, ...body });
        setNotice(null);
      } catch (e) {
        setNotice((e as Error).message);
      }
      await refresh();
    },
    [pid, refresh],
  );

  return {
    state,
    error,
    notice,
    setVibe: (vibe: Vibe) => act('/api/vibe', { vibe }),
    claim: () => act('/api/claim', {}),
    arrived: (target: 'rec' | 'deal' | 'meet') => act('/api/arrived', { target }),
    share: (on: boolean) => act('/api/share', { on }),
    pair: (code: string) => act('/api/friend', { code }),
    lost: () => act('/api/lost', {}),
    help: (on: boolean) => act('/api/help', { on }),
  };
}

export type Participant = ReturnType<typeof useParticipant>;

// Minutele de mers pe /p: cel puțin 1.
export const minutes = (lengthUnits: number) => Math.max(1, Math.ceil((lengthUnits * M_PER_UNIT) / WALK_M_PER_MIN));

// Ancora unei zone: centrul ei, lipit pe cea mai apropiată alee (09 §2.6).
export function anchor(zone: ZoneId): Point {
  const z = zoneById(zone);
  return snap([z.x, z.y]).at;
}

// Drumul din zona omului până la un punct: pe alei de la ancoră, apoi linia dreaptă spre țintă.
export function pathTo(zone: ZoneId, to: Point): RouteView {
  const w = walk(anchor(zone), to);
  const last = w.points[w.points.length - 1];
  const len = w.length + Math.hypot(to[0] - last[0], to[1] - last[1]);
  return { from: zone, to: zone, points: [...w.points, to], walkMin: minutes(len) };
}
