// Apariția la derulare (10c §4.7): elementele cu data-rv primesc o singură dată clasa „in”.
import { useEffect, useRef } from 'react';

// Firul Poveștii (10c §4.6): --p = cât din fir a trecut prin ecran, scris direct în DOM la fiecare derulare.
export function useScrollProgress() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.style.setProperty('--p', '1');
      return;
    }
    const update = () => {
      const r = el.getBoundingClientRect();
      const p = -r.top / Math.max(1, r.height - window.innerHeight);
      el.style.setProperty('--p', String(Math.max(0, Math.min(1, p))));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return ref;
}

export function useReveal() {
  useEffect(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[data-rv]')];
    // Cu mișcare redusă, toate sunt vizibile de la început.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const el of items) el.classList.add('in');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.15 },
    );
    for (const el of items) io.observe(el);
    return () => io.disconnect();
  }, []);
}
