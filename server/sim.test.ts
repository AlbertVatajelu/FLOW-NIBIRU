import { describe, expect, it } from 'vitest';
import { OPTIONS, ZONES, routeBetween, zoneById } from '../shared/fixture';
import { dealGate, forecast10, statusOf } from '../shared/rules';
import {
  ackHelp,
  arrive,
  claim,
  createState,
  decide,
  next,
  opsView,
  publicView,
  setEmergency,
  setHelp,
  setOffer,
  setVibe,
  start,
  tick,
  type State,
} from './sim';

const ticks = (s: State, n: number) => {
  for (let i = 0; i < n; i++) tick(s);
};
// Pornire + 20 de pași: alerta există (apare la al 12-lea pas), Center Stage e la 80%.
const started = () => {
  const s = createState();
  start(s);
  ticks(s, 20);
  return s;
};
const zone = (s: State, id: string) => opsView(s, '').zones.find((z) => z.id === id)!;

describe('demo-ul live (15 a6)', () => {
  it('22. pragurile și prognoza la 10 minute', () => {
    expect([59, 60, 84, 85].map(statusOf)).toEqual(['liber', 'aglomerat', 'aglomerat', 'foarte']);
    expect(forecast10([62, 64, 66])).toBe(86);
    expect(forecast10([98, 99, 100])).toBe(100);
  });

  it('23. regula ofertei', () => {
    expect(dealGate('active', 'liber', 'aglomerat', false).ok).toBe(true);
    expect(dealGate('active', 'liber', 'foarte', false).ok).toBe(false);
    expect(dealGate('active', 'aglomerat', 'aglomerat', false).ok).toBe(false);
    expect(dealGate('active', 'liber', 'aglomerat', true).ok).toBe(false);
    expect(dealGate('off', 'liber', 'aglomerat', false).ok).toBe(false);
  });

  it('24. alerta apare singură, cu aceleași cifre', () => {
    const s = started();
    expect(s.alert!.facts).toMatchObject({ density: 66, slope: 2, forecast10: 86, minutesToEvent: 20 });
    expect(next(s).error).toContain('Decide');
  });

  it('25. planul „câți anunțăm” rămâne doar la operator', () => {
    const s = started();
    const plan = s.alert!.plan;
    expect(plan.move).toBe(101);
    expect(plan.notify).toBe(404);
    expect(plan.split.length).toBeGreaterThanOrEqual(2);
    expect(plan.split.reduce((a, z) => a + z.share, 0)).toBeCloseTo(1, 9);
    expect(plan.split.map((z) => z.id)).not.toContain('center');

    setVibe(s, 'party-1', 'party');
    decide(s, true);
    const json = JSON.stringify(publicView(s, 'party-1'));
    expect(json).not.toContain('notify');
    expect(json).not.toContain('redirecționat');
    // Cheia „plan”: id-ul zonei „planete” conține literele, deci se caută câmpul, nu șirul.
    expect(json).not.toContain('"plan"');
  });

  it('26. nimic neaprobat nu ajunge la participant', () => {
    const s = started();
    setVibe(s, 'party-1', 'party');
    const before = publicView(s, 'party-1')!;
    expect(before.message).toBeNull();
    expect(before.rec).toBeNull();
    const json = JSON.stringify(before);
    for (const word of ['Iuly', 'estimare', 'pp/min']) expect(json).not.toContain(word);
    expect(arrive(s, 'party-1', 'rec').error).toContain('Nu ai');

    decide(s, true);
    const after = publicView(s, 'party-1')!;
    expect(after.phase).toBe('redirect');
    expect(after.rec!.option.id).toBe('iuly');
    expect(after.rec!.route.to).toBe('beraria');
  });

  it('27. respingerea', () => {
    const s = started();
    decide(s, false);
    ticks(s, 20);
    expect(setOffer(s, true).error).toBeNull();
    const view = publicView(s, 'p-000001')!;
    expect(view.message).toBeNull();
    expect(zone(s, 'center').status).toBe('foarte');
    expect(view.deal!.canClaim).toBe(false);
    const res = claim(s, 'p-000001');
    expect('error' in res && res.error).toContain('foarte aglomerată');
  });

  it('28. oferta pornește doar manual, se oprește singură, codurile rămân', () => {
    const s = started();
    decide(s, true);
    ticks(s, 10);
    expect(publicView(s, 'p-000001')!.deal!.canClaim).toBe(false);
    expect(s.offer.status).toBe('off');

    expect(setOffer(s, true).error).toBeNull();
    const first = claim(s, 'p-000001');
    expect('claim' in first && first.claim.code).toMatch(/^ZEST-[A-Z2-9]{4}$/);

    next(s);
    ticks(s, 3);
    expect(s.offer.status).toBe('paused_auto');
    const second = claim(s, 'p-000002');
    expect('error' in second && second.error).toContain('s-a oprit');
    expect(publicView(s, 'p-000001')!.deal!.claim).not.toBeNull();
    expect(publicView(s, 'p-000002')!.deal!.claim).toBeNull();
    expect(setOffer(s, true).error).toContain('nu poate porni');

    expect(arrive(s, 'p-000001', 'deal').error).toBeNull();
    expect(s.claims[0].scannedAt).toBeDefined();

    next(s);
    expect(opsView(s, '').results).toMatchObject({ peakWith: 80, peakWithout: 91, claimed: 1, scanned: 1 });
  });

  it('29. zonele recomandate rămân Liber tot scenariul aprobat', () => {
    const s = started();
    decide(s, true);
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 30; i++) {
        tick(s);
        for (const id of ['arena', 'beraria', 'parc', 'planete']) expect(zone(s, id).status).toBe('liber');
      }
      next(s);
    }
  });

  it('30. traseele merg pe alei și ocolesc Center Stage', () => {
    for (const o of OPTIONS.filter((x) => x.zoneId !== 'center')) expect(routeBetween('center', o.zoneId)).not.toBeNull();
    for (const z of ZONES.filter((x) => x.id !== 'partners')) expect(routeBetween(z.id, 'partners')).not.toBeNull();
    const hot = zoneById('center');
    for (const from of ['arena', 'beraria', 'parc', 'planete', 'gate'] as const) {
      const { points } = routeBetween(from, 'partners')!;
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, ((hot.x - a[0]) * dx + (hot.y - a[1]) * dy) / len2)) : 0;
        expect(Math.hypot(hot.x - (a[0] + t * dx), hot.y - (a[1] + t * dy))).toBeGreaterThanOrEqual(78);
      }
    }
  });

  it('31. cererea de ajutor', () => {
    const s = createState();
    setEmergency(s, true);
    expect(s.phase).toBe('idle');
    expect(setHelp(s, 'p-000001', true).error).toBeNull();

    const help = publicView(s, 'p-000001')!.me.help!;
    expect(help.ack).toBe(false);
    expect(help.point).toBe('Help Desk');
    expect(help.route.points.length).toBeGreaterThanOrEqual(2);
    expect(publicView(s, 'p-000002')!.me.help).toBeNull();
    expect(JSON.stringify(publicView(s, 'p-000002'))).not.toContain('p-000001');

    expect(opsView(s, '').help).toMatchObject([{ pid: 'p-000001', zoneId: 'center', ack: false, point: 'Help Desk' }]);
    setHelp(s, 'p-000001', true);
    expect(opsView(s, '').help.length).toBe(1);

    expect(ackHelp(s, 'p-000001').error).toBeNull();
    expect(publicView(s, 'p-000001')!.me.help!.ack).toBe(true);

    setHelp(s, 'p-000001', false);
    expect(opsView(s, '').help.length).toBe(0);
    expect(ackHelp(s, 'p-000001').error).toBe('Cererea nu mai există.');
  });
});
