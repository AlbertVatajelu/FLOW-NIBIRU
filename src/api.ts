// Apelurile la server, id-ul participantului, cheia operatorului (04 §6; 10b §1.3–§1.5).

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Fără body → GET; cu body → POST cu JSON. Cu cheie → antetul x-ops-key.
export async function call<T>(path: string, body?: unknown, key?: string | null): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key) headers['x-ops-key'] = key;
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Eroare ${res.status}`, res.status);
  return data as T;
}

let pid: string | null = null;

// Din ?pid= (telefoanele de probă) sau unul aleator, ținut în localStorage.
export function participantId(): string {
  if (pid) return pid;
  const fromUrl = new URLSearchParams(location.search).get('pid');
  if (fromUrl) return (pid = fromUrl);
  let stored = localStorage.getItem('flow-pid');
  if (!stored) {
    const n = crypto.getRandomValues(new Uint32Array(2));
    stored = `p-${n[0]}${n[1]}`;
    localStorage.setItem('flow-pid', stored);
  }
  return (pid = stored);
}

// Cheia se citește o dată din ?key=, se ține în sessionStorage și se scoate din bara de adrese.
export function opsKey(): string | null {
  const url = new URL(location.href);
  const k = url.searchParams.get('key');
  if (k) {
    sessionStorage.setItem('flow-ops-key', k);
    url.searchParams.delete('key');
    history.replaceState(history.state, '', url);
  }
  return sessionStorage.getItem('flow-ops-key');
}

export function setOpsKey(k: string) {
  sessionStorage.setItem('flow-ops-key', k);
}
