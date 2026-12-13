// Rama de telefon din HUD și bara de taburi, comună /p și telefonului din HUD (10c §3.7; 10a C4, C10; 11 §3.14, §3.17).
import type { CSSProperties, ReactNode } from 'react';

// Rama: insula, bara de stare (ora; semnalul cu 4 bare, ultima stinsă, și bateria), apoi conținutul. Doar în HUD.
export function PhoneFrame({ clock, children }: { clock: string; children: ReactNode }) {
  return (
    <div className="device">
      <span className="device-island" aria-hidden="true" />
      <div className="device-status" aria-hidden="true">
        <span>{clock}</span>
        <svg width="54" height="14" viewBox="0 0 54 14" fill="#fff">
          <rect x="0" y="9" width="3" height="4" rx="1" />
          <rect x="5" y="7" width="3" height="6" rx="1" />
          <rect x="10" y="4" width="3" height="9" rx="1" />
          <rect x="15" y="1" width="3" height="12" rx="1" opacity="0.35" />
          <rect x="28.5" y="2.5" width="21" height="9" rx="2.5" fill="none" stroke="#fff" strokeWidth="1.2" />
          <rect x="30.5" y="4.5" width="13" height="5" rx="1.2" />
          <rect x="51" y="5" width="2" height="4" rx="1" />
        </svg>
      </div>
      {children}
    </div>
  );
}

// Pictograme pline pe o grilă de 24 × 24 (regula de umplere implicită, nonzero).
export const ICONS = {
  home: 'M12 3 L2.5 11.5 L5.5 11.5 L5.5 20 L10.5 20 L10.5 14.5 L13.5 14.5 L13.5 20 L18.5 20 L18.5 11.5 L21.5 11.5 Z',
  info: 'M12 2 A10 10 0 1 0 12 22 A10 10 0 0 0 12 2 Z M13 17 L11 17 L11 11 L13 11 L13 17 Z M13 9 L11 9 L11 7 L13 7 L13 9 Z',
  map: 'M12 2 A7 7 0 0 0 5 9 C5 14.2 12 22 12 22 C12 22 19 14.2 19 9 A7 7 0 0 0 12 2 Z M12 11.5 A2.5 2.5 0 1 1 12 6.5 A2.5 2.5 0 0 1 12 11.5 Z',
  deals:
    'M21.4 11.6 L12.4 2.6 A2 2 0 0 0 11 2 L4 2 A2 2 0 0 0 2 4 L2 11 C2 11.5 2.2 12 2.6 12.4 L11.6 21.4 A2 2 0 0 0 14.4 21.4 L21.4 14.4 A2 2 0 0 0 21.4 11.6 Z M6.5 8 A1.5 1.5 0 1 1 6.5 5 A1.5 1.5 0 0 1 6.5 8 Z',
  story: 'M11 6 C9 4.6 6 4 2 4 L2 19 C6 19 9 19.6 11 21 Z M13 6 C15 4.6 18 4 22 4 L22 19 C18 19 15 19.6 13 21 Z',
  program:
    'M7 2 L7 4 L5 4 A2 2 0 0 0 3 6 L3 20 A2 2 0 0 0 5 22 L19 22 A2 2 0 0 0 21 20 L21 6 A2 2 0 0 0 19 4 L17 4 L17 2 L15 2 L15 4 L9 4 L9 2 L7 2 Z M19 10 L19 20 L5 20 L5 10 L19 10 Z',
};

export interface Tab<Id extends string> {
  id: Id;
  label: string;
  icon: keyof typeof ICONS;
  dot?: boolean;
}

export function TabBar<Id extends string>({
  tabs,
  current,
  onPick,
}: {
  tabs: Tab<Id>[];
  current: Id;
  onPick: (id: Id) => void;
}) {
  const i = tabs.findIndex((t) => t.id === current);
  return (
    <nav className="tabbar" aria-label="Secțiuni" style={{ '--n': tabs.length, '--i': i } as CSSProperties}>
      <span className="tab-pill" />
      {tabs.map((t) => (
        <button
          key={t.id}
          className={t.id === current ? 'active' : undefined}
          aria-current={t.id === current ? 'page' : undefined}
          onClick={() => onPick(t.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={ICONS[t.icon]} />
          </svg>
          {t.label}
          {t.dot && <span className="dot" aria-label="noutăți" />}
        </button>
      ))}
    </nav>
  );
}
