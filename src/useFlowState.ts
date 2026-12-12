import { useCallback, useEffect, useState } from 'react';
import { ApiError, call } from './api';

export interface FlowError {
  message: string;
  status: number;
}

// Doar în build-ul pentru Vercel (VITE_PAUSE_HIDDEN=1, vezi vercel.json): cât fila e ascunsă nu cere nimic,
// iar la revenire cere imediat (abatere voită: limitele gratuite Vercel și Redis). Pe laptop rămâne ca în kit.
const PAUSE_HIDDEN = import.meta.env.VITE_PAUSE_HIDDEN === '1';

// Cere starea imediat la montare, apoi la fiecare 1000 ms. La eșec păstrează ultima stare.
export function useFlowState<T>(path: string, key?: string | null) {
  const [state, setState] = useState<T | null>(null);
  const [error, setError] = useState<FlowError | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await call<T>(path, undefined, key));
      setError(null);
    } catch (e) {
      setError({ message: (e as Error).message, status: e instanceof ApiError ? e.status : 0 });
    }
  }, [path, key]);

  useEffect(() => {
    const tick = () => {
      if (!(PAUSE_HIDDEN && document.hidden)) void refresh();
    };
    tick();
    // shortcut: polling; treci la SSE dacă întârzierea de 1 s deranjează
    const id = setInterval(tick, 1000);
    if (PAUSE_HIDDEN) document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  return { state, error, refresh };
}
