// Fișa trasă de peste hartă (10c §4.3; 11 §3.21). Poziția o scrie direct în DOM, doar prin transform.
import { useCallback, useEffect, useRef, type ReactNode } from 'react';

const GRAB = 30; // cât rămâne la vedere jos de tot: mânerul
const PEEK = 176;
type Step = 'min' | 'peek' | 'mid' | 'full';
const STEPS: Step[] = ['min', 'peek', 'mid', 'full'];
const isWide = () => matchMedia('(min-width: 900px)').matches;

export function Sheet({
  label,
  rest,
  resetKey,
  onClose,
  onSettle,
  children,
}: {
  label: string;
  rest: 'peek' | 'mid'; // treapta de repaus
  resetKey: string; // fișa se reașază când se schimbă
  onClose?: () => void;
  onSettle?: (covered: number) => void; // câți pixeli din hartă acoperă fișa
  children: ReactNode;
}) {
  const el = useRef<HTMLElement>(null);
  const grab = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const s = useRef({ min: GRAB, peek: PEEK, mid: PEEK, full: PEEK, tall: false, visible: PEEK, step: 'peek' as Step, drag: false });
  const settle = useRef(onSettle);
  settle.current = onSettle;
  const restRef = useRef(rest);
  restRef.current = rest;

  const stage = () => el.current!.closest<HTMLElement>('.map-stage')!;
  const controls = () => stage().querySelectorAll<HTMLElement>('.leaflet-bottom');

  // Mută fișa la „visible” pixeli la vedere; zoomul Leaflet și mențiunea OSM urcă deasupra ei.
  const place = useCallback((visible: number, done = true) => {
    const st = s.current;
    const node = el.current!;
    st.visible = visible;
    if (isWide()) {
      node.style.height = '';
      node.style.transform = '';
      node.classList.add('scrolls');
      controls().forEach((c) => (c.style.bottom = ''));
      if (done) settle.current?.(0);
      return;
    }
    node.style.height = `${st.full}px`;
    node.style.transform = `translateY(${st.full - visible}px)`;
    controls().forEach((c) => (c.style.bottom = `${visible}px`));
    const top = visible >= st.full;
    // Conținutul se derulează doar când fișa e sus de tot și conținutul e înalt.
    node.classList.toggle('scrolls', top && st.tall);
    if (!top) body.current!.scrollTop = 0;
    if (done) {
      grab.current!.setAttribute('aria-expanded', String(top));
      settle.current?.(visible);
    }
  }, []);

  const go = useCallback(
    (step: Step) => {
      s.current.step = step;
      place(s.current[step]);
    },
    [place],
  );

  // Cele patru trepte, în pixeli vizibili.
  const measure = useCallback(() => {
    const st = s.current;
    if (st.drag) return;
    const H = stage().clientHeight;
    const under = parseFloat(getComputedStyle(stage()).getPropertyValue('--under-bar')) || 74;
    const content = GRAB + inner.current!.offsetHeight + 16;
    const room = Math.max(PEEK, H - under - 52);
    st.full = Math.min(room, content);
    st.peek = Math.min(PEEK, st.full);
    st.mid = Math.min(Math.max(st.peek, Math.round(0.5 * H)), st.full);
    st.tall = content - room > 1;
    place(st[st.step]);
  }, [place]);

  useEffect(() => {
    const ro = new ResizeObserver(measure);
    ro.observe(inner.current!);
    ro.observe(stage());
    const st = stage();
    return () => {
      ro.disconnect();
      // La părăsirea hărții: controalele Leaflet revin la locul lor și harta primește 0.
      st.querySelectorAll<HTMLElement>('.leaflet-bottom').forEach((c) => (c.style.bottom = ''));
      settle.current?.(0);
    };
  }, [measure]);

  // Se reașază la treapta de repaus ori de câte ori se schimbă selecția, alternativa sau rezultatele.
  useEffect(() => {
    s.current.step = restRef.current;
    measure();
  }, [rest, resetKey, measure]);

  // Tragerea (doar pe telefon, doar butonul principal).
  const drag = useRef({ id: -1, y0: 0, v0: 0, lastY: 0, lastT: 0, vel: 0 });
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || isWide()) return;
    // Dacă fișa se derulează și degetul e pe conținut, se derulează conținutul, nu se trage fișa.
    if (el.current!.classList.contains('scrolls') && body.current!.contains(e.target as Node)) return;
    drag.current = { id: e.pointerId, y0: e.clientY, v0: s.current.visible, lastY: e.clientY, lastT: e.timeStamp, vel: 0 };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const st = s.current;
    if (d.id !== e.pointerId) return;
    const up = d.y0 - e.clientY;
    if (!st.drag) {
      if (Math.abs(up) < 6) return; // primii 6 px nu contează: o atingere rămâne atingere
      st.drag = true;
      el.current!.setPointerCapture(e.pointerId);
      stage().classList.add('sheet-drag');
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.vel = 0.6 * d.vel + 0.4 * ((d.lastY - e.clientY) / dt);
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    place(Math.max(GRAB, Math.min(st.full, d.v0 + up)), false);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    const st = s.current;
    if (d.id !== e.pointerId) return;
    d.id = -1;
    if (!st.drag) return;
    st.drag = false;
    stage().classList.remove('sheet-drag');
    // Se oprește la treapta cea mai apropiată de țintă; la egalitate câștigă prima (min, peek, mid, full).
    const target = st.visible + d.vel * 170;
    let best: Step = 'min';
    for (const step of STEPS) if (Math.abs(st[step] - target) < Math.abs(st[best] - target)) best = step;
    go(best);
    // Clicul care ar urma imediat după tragere e înghițit.
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
  };

  // Mânerul comută: sus de tot → peek; jos de tot → treapta de repaus; altfel → sus de tot.
  const toggle = () => {
    const st = s.current;
    if (st.visible >= st.full) go('peek');
    else if (st.visible <= st.min) go(restRef.current);
    else go('full');
  };

  return (
    <section
      ref={el}
      className="sheet"
      aria-label={label}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <button ref={grab} className="sheet-grab" aria-label="Mărește sau micșorează fișa" aria-expanded="false" onClick={toggle} />
      {onClose && (
        <button className="sheet-x" aria-label="Închide" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6 L18 18 M18 6 L6 18" />
          </svg>
        </button>
      )}
      <div ref={body} className="sheet-body">
        <div ref={inner} className="sheet-in">
          {children}
        </div>
      </div>
    </section>
  );
}
