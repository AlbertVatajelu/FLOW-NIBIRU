// Curentul de linii din primul ecran (10c §5.1). Decor, nu date: nu arată oameni și nu vine din simulare.
import { useEffect, useRef } from 'react';

const K = 21; // punctele de istoric ale unei linii
const ALPHA = [0.62, 0.4, 0.22, 0.09]; // cele patru trepte ale cozii, de la cap spre coadă
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Line {
  x: number;
  y: number;
  hx: Float32Array;
  hy: Float32Array;
  k: number;
  acc: number;
}

export function FlowField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current!;
    const hero = cv.parentElement!;
    const ctx = cv.getContext('2d')!;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let w = 0;
    let h = 0;
    let nx = 0.5;
    let cone = 0.55;
    let axis = 0;
    let lines: Line[] = [];
    let raf = 0;
    let prev = 0;
    let visible = false;
    // Obstacolul: cursorul sau, fără el, un punct care se plimbă singur.
    const ob = { x: -999, y: -999, a: 0, tx: -999, ty: -999, ta: 0, moved: -Infinity };

    const spawn = (l: Line, warm: boolean) => {
      const u1 = Math.random() * 2 - 1;
      const u2 = Math.random();
      const th = axis + u1 * cone * (0.3 + 0.7 * u2);
      const rho = 0.13 * h + (warm ? Math.random() * 1.3 * h : 0);
      l.x = nx * w + rho * Math.sin(th);
      l.y = -0.14 * h + rho * Math.cos(th);
      l.k = 0.75 + Math.random() * 0.5;
      l.acc = 0;
      l.hx.fill(l.x);
      l.hy.fill(l.y);
    };
    const fresh = (warm: boolean): Line => {
      const l = { x: 0, y: 0, hx: new Float32Array(K), hy: new Float32Array(K), k: 1, acc: 0 };
      spawn(l, warm);
      return l;
    };

    // Câmpul de viteză în (x, y) la timpul T, cu obstacolul (ox, oy, a).
    const field = (x: number, y: number, T: number, ox: number, oy: number, a: number): [number, number] => {
      const dx = x - nx * w;
      const dy = y + 0.14 * h;
      const r = Math.hypot(dx, dy) || 1;
      const s = 2.3 * clamp((0.36 * h) / r, 0.38, 1.7);
      const n = 0.16 * Math.sin(0.006 * x + 0.00035 * T) * Math.cos(0.005 * y - 0.00028 * T);
      const ux = (dx / r) * Math.cos(n) - (dy / r) * Math.sin(n);
      const uy = (dx / r) * Math.sin(n) + (dy / r) * Math.cos(n);
      let vx = s * ux;
      let vy = s * uy;
      if (a > 1) {
        const px = x - ox;
        const py = y - oy;
        let rho2 = px * px + py * py;
        if (rho2 < 40 * a * a) {
          rho2 = Math.max(rho2, a * a);
          const lx = px * ux + py * uy;
          const ly = -px * uy + py * ux;
          const f = (s * a * a) / (rho2 * rho2);
          const bx = -f * (lx * lx - ly * ly);
          const by = -f * 2 * lx * ly;
          vx += bx * ux - by * uy;
          vy += bx * uy + by * ux;
        }
      }
      return [vx, vy];
    };

    // Imaginea statică: primul cadru și, cu mișcare redusă, singurul. „Ca o fotografie cu expunere lungă.”
    const drawStatic = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(188, 231, 255, 0.17)';
      ctx.lineWidth = 1;
      const ox = 0.6 * w;
      const oy = 0.46 * h;
      const a = 0.09 * Math.min(w, h);
      ctx.beginPath();
      for (let i = 0; i < Math.min(lines.length, 240); i++) {
        const l = fresh(false);
        let { x, y } = l;
        ctx.moveTo(x, y);
        for (let step = 0; step < 500 && y < h + 30 && x > -30 && x < w + 30; step++) {
          const [vx, vy] = field(x, y, 0, ox, oy, a);
          x += vx * 3;
          y += vy * 3;
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };

    const frame = (now: number) => {
      const dt = clamp((now - prev) / 16.7, 0.2, 2.5);
      prev = now;
      if (now - ob.moved > 2600) {
        const tt = now * 0.00022;
        ob.tx = w * (0.5 + 0.3 * Math.sin(1.3 * tt));
        ob.ty = h * (0.48 + 0.2 * Math.sin(1.9 * tt + 1));
        ob.ta = 0.09 * Math.min(w, h);
      }
      ob.x += (ob.tx - ob.x) * Math.min(1, 0.08 * dt);
      ob.y += (ob.ty - ob.y) * Math.min(1, 0.08 * dt);
      ob.a += (ob.ta - ob.a) * Math.min(1, 0.06 * dt);

      for (const l of lines) {
        const [vx, vy] = field(l.x, l.y, now, ob.x, ob.y, ob.a);
        l.x += vx * l.k * dt;
        l.y += vy * l.k * dt;
        l.acc += dt;
        if (l.acc >= 5) {
          l.acc -= 5;
          l.hx.copyWithin(1, 0, K - 1);
          l.hy.copyWithin(1, 0, K - 1);
          l.hx[0] = l.x;
          l.hy[0] = l.y;
        }
        // Renaște abia când i-a ieșit și coada.
        if (l.hy[K - 1] > h + 20 || l.x < -260 || l.x > w + 260) spawn(l, false);
      }

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 1.1;
      for (let t = 0; t < 4; t++) {
        ctx.strokeStyle = `rgba(188, 231, 255, ${ALPHA[t]})`;
        ctx.beginPath();
        for (const l of lines) {
          // Prima treaptă pornește din poziția curentă.
          if (t === 0) ctx.moveTo(l.x, l.y);
          else ctx.moveTo(l.hx[5 * t], l.hy[5 * t]);
          for (let j = t === 0 ? 0 : 5 * t + 1; j <= 5 * t + 5; j++) ctx.lineTo(l.hx[j], l.hy[j]);
        }
        ctx.stroke();
      }
      raf = requestAnimationFrame(frame);
    };

    // La orice schimbare: se oprește bucla, se desenează imaginea statică și, dacă e cazul, se repornește.
    const restart = () => {
      cancelAnimationFrame(raf);
      drawStatic();
      if (visible && !reduce.matches) {
        prev = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const resize = () => {
      w = cv.clientWidth;
      h = cv.clientHeight;
      const dpr = Math.min(2, devicePixelRatio);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const wide = w > 1.05 * h;
      nx = wide ? 0.7 : 0.5;
      cone = wide ? 0.82 : 0.55;
      axis = wide ? -0.2 : 0;
      lines = Array.from({ length: Math.min(1400, Math.round((w * h) / 700)) }, () => fresh(true));
      restart();
    };

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      ob.tx = e.clientX - r.left;
      ob.ty = e.clientY - r.top;
      ob.ta = 0.11 * Math.min(w, h);
      ob.moved = performance.now();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    const io = new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      restart();
    });
    io.observe(cv);
    reduce.addEventListener('change', restart);
    hero.addEventListener('pointermove', onMove);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      reduce.removeEventListener('change', restart);
      hero.removeEventListener('pointermove', onMove);
    };
  }, []);

  return <canvas ref={ref} className="flow-field" aria-hidden="true" />;
}
