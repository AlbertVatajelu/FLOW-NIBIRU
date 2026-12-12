// Planetele „Descoperă NIBIRU” (10c §5.2). Fiecare planetă e o categorie de locuri.
import { useEffect, useRef, useState } from 'react';
import { CATS, CAT_LABEL, type Cat } from '../../shared/world';
import { SPHERES } from '../map/NibiruMap';

const CX = 320;
const CY = 170;

// Semiaxa, raza de bază și viteza unghiulară (Kepler) ale planetei i.
const PLANETS = CATS.map((cat, i) => {
  const a = 60 + 34 * i;
  return { cat, a, R: 0.34 * SPHERES[i].r + 5, w: 0.42 * (60 / a) ** 1.5, ...SPHERES[i] };
});

export function Orrery({ onPick }: { onPick: (cat: Cat) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const theta = useRef(PLANETS.map((_, i) => 2.4 * i));
  const [, redraw] = useState(0);
  const [hot, setHot] = useState<Cat | null>(null);
  const hotRef = useRef(hot);
  hotRef.current = hot;

  // Rulează doar cât e pe ecran; cu mișcare redusă rămâne o singură imagine.
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let prev = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      // Planetele stau pe loc cât cursorul sau focusul e pe o categorie.
      if (!hotRef.current) {
        PLANETS.forEach((p, i) => (theta.current[i] += p.w * dt));
        redraw((n) => n + 1);
      }
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver((entries) => {
      cancelAnimationFrame(raf);
      if (entries[0].isIntersecting) {
        prev = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(box.current!);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, []);

  // Cele din față (sin θ mare) se desenează ultimele.
  const order = PLANETS.map((p, i) => ({ p, i, th: theta.current[i] })).sort(
    (x, y) => Math.sin(x.th) - Math.sin(y.th),
  );

  return (
    <div className="orrery" ref={box}>
      <svg viewBox="0 0 640 340" aria-hidden="true">
        <defs>
          {PLANETS.map((p, i) => {
            const th = theta.current[i];
            const m = Math.hypot(Math.cos(th), 0.4 * Math.sin(th));
            return (
              <radialGradient
                key={p.cat}
                id={`orb-${p.cat}`}
                r="75%"
                cx={`${50 - (Math.cos(th) / m) * 30}%`}
                cy={`${50 - ((0.4 * Math.sin(th)) / m) * 30}%`}
              >
                <stop offset="0" stopColor={p.light} />
                <stop offset="1" stopColor={p.dark} />
              </radialGradient>
            );
          })}
        </defs>
        {PLANETS.map((p) => (
          <ellipse key={p.cat} className="orbit" cx={CX} cy={CY} rx={p.a} ry={0.4 * p.a} />
        ))}
        <circle cx={CX} cy={CY} r={3} fill="#fff" />
        {order.map(({ p, th }) => (
          <circle
            key={p.cat}
            className="planet"
            cx={CX + p.a * Math.cos(th)}
            cy={CY + 0.4 * p.a * Math.sin(th)}
            r={p.R * (1 + 0.16 * Math.sin(th))}
            fill={`url(#orb-${p.cat})`}
            stroke="#fff"
            strokeWidth={hot === p.cat ? 2 : 0}
          />
        ))}
      </svg>
      <div className="cats">
        {PLANETS.map((p) => (
          <button
            key={p.cat}
            onPointerEnter={() => setHot(p.cat)}
            onPointerLeave={() => setHot(null)}
            onFocus={() => setHot(p.cat)}
            onBlur={() => setHot(null)}
            onClick={() => onPick(p.cat)}
          >
            <i style={{ background: p.light }} />
            {CAT_LABEL[p.cat]}
          </button>
        ))}
      </div>
    </div>
  );
}
