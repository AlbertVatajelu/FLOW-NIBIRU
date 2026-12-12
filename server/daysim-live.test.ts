// Demo-ul live pe motorul zilelor, la mărime reală (100.000 de oameni): aceeași zi ca în HUD, decizia operatorului,
// telefoanele legate de oameni simulați și AI-ul pe alerta nouă.
import { describe, expect, it, vi } from 'vitest';
import { enrich } from './ai';
import { DEFAULT_CONFIG, createDay, runDay, type Day } from './daysim';
import { cloudStore, memoryRedis } from './liveCloud';
import {
  MODE,
  STEP_MS,
  arrive,
  createState,
  decide,
  lost,
  pairUp,
  publicView,
  replay,
  setShare,
  setVibe,
  start,
  tick,
  type State,
} from './liveDay';
import { SCENARIOS, STEPS } from '../shared/world';
import { ZONES } from '../shared/fixture';

vi.mock('./ai', () => ({ enrich: vi.fn() }));
const enrichMock = vi.mocked(enrich);

const days = new Map<number, ReturnType<typeof runDay>>();
const flowDay = (k: number) => {
  if (!days.has(k)) days.set(k, runDay(SCENARIOS[k], MODE, DEFAULT_CONFIG));
  return days.get(k)!;
};
const drive = (day: Day, each: (day: Day) => void) => {
  do each(day);
  while (day.next());
  return day.result();
};

describe('demo-ul live: aceeași simulare', () => {
  it.each([0, 1])('fără om (ziua %i), ziua live e exact ziua cu FLOW din HUD, oricât des citești vederea', (k) => {
    const live = drive(createDay(SCENARIOS[k], MODE, DEFAULT_CONFIG, { handover: STEPS }), (d) => void d.view());
    expect(live).toEqual(flowDay(k));
  }, 120_000);

  it('preluare la 21:00, operatorul aprobă fiecare alertă după un pas: tot aceeași zi', () => {
    const live = drive(createDay(SCENARIOS[0], MODE, DEFAULT_CONFIG, { handover: 60 }), (d) => {
      for (const p of d.view().pending) d.approve(p.areaIndex);
    });
    expect(DEFAULT_CONFIG.operatorDelayMin).toBe(5);
    expect(live.alerts.length).toBeGreaterThan(0);
    expect(live).toEqual(flowDay(0));
  }, 120_000);

  it('respingerea: nu pleacă nicio invitație, iar zona rămâne mai plină decât la aprobare', () => {
    const run = (approve: boolean) => {
      const d = createDay(SCENARIOS[0], MODE, DEFAULT_CONFIG, { handover: 60 });
      while (d.done() < 60) d.next();
      while (d.view().pending.length === 0) d.next();
      const a = d.view().pending[0].areaIndex;
      void (approve ? d.approve(a) : d.reject(a));
      const people: number[] = [];
      for (let k = 0; k < 6; k++) {
        d.next();
        people.push(d.view().zones[a].people);
      }
      return { a, alerts: d.view().alerts.filter((x) => x.step >= 60 && x.areaIndex === a), people };
    };
    const yes = run(true);
    const no = run(false);
    expect(no.a).toBe(yes.a);
    expect(no.alerts).toEqual([]);
    expect(yes.alerts[0].notified).toBeGreaterThan(0);
    const sum = (x: number[]) => x.reduce((t, y) => t + y, 0);
    expect(sum(no.people)).toBeGreaterThan(sum(yes.people));
  }, 120_000);
});

describe('demo-ul live: telefonul și jurnalul', () => {
  // Starea pornită la 21:00, cu motorul în memorie.
  const begin = () => {
    const s = createState();
    let e = replay(s);
    start(s, 0, 60, () => (e = replay(s)));
    return { s, step: () => tick(s, e) };
  };

  it('telefonul primește un om din zona alertei; după aprobare, recomandarea; „Am ajuns” îl mută', () => {
    const { s, step } = begin();
    while (!s.view!.pending.length) step();
    const zone = s.view!.pending.at(-1)!.areaIndex;
    setVibe(s, 'pid-phone1', 'party');
    expect(publicView(s, 'pid-phone1')!.me.linked).toBe(false);
    expect(decide(s, ZONES[zone].id, true)).toEqual({ error: null });
    step();
    const me = publicView(s, 'pid-phone1')!;
    expect(s.participants['pid-phone1'].agent).toBeGreaterThanOrEqual(0);
    expect(me.me).toMatchObject({ linked: true, zoneId: ZONES[zone].id });
    expect(me.message).toContain(ZONES[zone].name);
    expect(me.rec).not.toBeNull();
    const to = Number(me.rec!.option.id);
    expect(arrive(s, 'pid-phone1', 'rec')).toEqual({ error: null });
    step();
    const after = publicView(s, 'pid-phone1')!;
    expect(after.me.arrived).toBe(me.rec!.option.name);
    expect(after.me.zoneId).toBe(me.rec!.option.zoneId);
    expect(s.participants['pid-phone1'].target).toBe(to);
  }, 120_000);

  it('„Găsește un prieten”: legare cu cod, despărțire, același loc liber pe ambele telefoane, amândoi ajung', () => {
    const { s, step } = begin();
    while (!s.view!.pending.length) step();
    const zone = s.view!.pending.at(-1)!.areaIndex;
    const [A, B] = ['pid-friend-a', 'pid-friend-b'];
    setVibe(s, A, 'party');
    expect(pairUp(s, A, 'ABCD').error).toBe('Pornește întâi partajarea locației.');
    for (const pid of [A, B]) expect(setShare(s, pid, true)).toEqual({ error: null });
    expect(pairUp(s, A, 'ZZZZ').error).not.toBeNull();
    expect(pairUp(s, A, s.participants[A].code!).error).not.toBeNull();
    expect(pairUp(s, A, s.participants[B].code!)).toEqual({ error: null });
    expect(pairUp(s, B, s.participants[A].code!).error).toBe('Ai deja un prieten legat.');
    publicView(s, A);
    publicView(s, B);
    expect(decide(s, ZONES[zone].id, true)).toEqual({ error: null });
    step();

    // Împreună: se văd unul pe altul, fără loc de întâlnire; identitatea prietenului nu ajunge pe telefon.
    const a0 = publicView(s, A)!;
    expect(a0.friend).toMatchObject({ share: true, paired: true, friend: { zoneId: a0.me.zoneId }, meet: null });
    expect(JSON.stringify(a0)).not.toContain(B);

    // A urmează recomandarea și pleacă; la pasul următor, FLOW vede că s-au pierdut și dă același loc la amândoi.
    expect(arrive(s, A, 'rec')).toEqual({ error: null });
    for (let k = 0; k < 6 && !publicView(s, A)!.friend.meet; k++) step();
    const a1 = publicView(s, A)!.friend;
    const b1 = publicView(s, B)!.friend;
    expect(a1.meet).not.toBeNull();
    expect(a1.meet!.why).toBe('auto');
    expect([b1.meet!.venue, b1.meet!.at]).toEqual([a1.meet!.venue, a1.meet!.at]);
    expect(s.view!.zones[ZONES.findIndex((z) => z.id === a1.meet!.zoneId)].status).toBe('liber');

    // Fiecare apasă „Am ajuns”; oamenii lor ajung la loc prin motor.
    for (const pid of [A, B]) expect(arrive(s, pid, 'meet')).toEqual({ error: null });
    for (let k = 0; k < 24 && !publicView(s, A)!.friend.meet!.found; k++) step();
    expect(publicView(s, A)!.friend.meet).toMatchObject({ arrived: true, friendArrived: true, found: true });
    expect(lost(s, A)).toEqual({ error: null });
    expect(publicView(s, B)!.friend.meet!.why).toBe('button');

    // Partajarea oprită desparte perechea: B nu mai vede nimic despre A.
    expect(setShare(s, A, false)).toEqual({ error: null });
    expect(publicView(s, B)!.friend).toMatchObject({ share: true, paired: false, friend: null, meet: null });
  }, 120_000);

  it('motorul refăcut din jurnal ajunge la aceeași vedere ca motorul din memorie', () => {
    const { s, step } = begin();
    for (let k = 0; k < 12; k++) {
      publicView(s, `pid-ph-${k}`);
      for (const p of s.view!.pending) if (k % 2) decide(s, ZONES[p.areaIndex].id, k % 4 === 1);
      step();
    }
    const again = replay(JSON.parse(JSON.stringify(s)) as State);
    expect(JSON.stringify(again.day.view())).toBe(JSON.stringify(s.view));
  }, 120_000);

  it('alerta nouă: AI-ul scrie rezumatul; fără AI rămâne pe reguli, cu motivul', async () => {
    let t = 1_000_000;
    const ok = cloudStore(memoryRedis(), () => t);
    enrichMock.mockResolvedValue({ summary: 'Rezumat AI.', recs: [] });
    await ok.run((s, engine) => start(s, 0, 60, engine), true);
    let s = await ok.run((x) => x);
    while (!Object.values(s.texts).some((x) => x.source === 'ai')) {
      t += STEP_MS;
      s = await ok.run((x) => x, true);
      expect(s.phase).toBe('running');
    }
    expect([s.ai, Object.values(s.texts).find((x) => x.source === 'ai')!.summary]).toEqual(['ai', 'Rezumat AI.']);

    t = 1_000_000;
    const down = cloudStore(memoryRedis(), () => t);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    enrichMock.mockRejectedValue(new Error('lipsește ANTHROPIC_API_KEY'));
    await down.run((x, engine) => start(x, 0, 60, engine), true);
    s = await down.run((x) => x);
    while (s.ai === 'idle') {
      t += STEP_MS;
      s = await down.run((x) => x, true);
    }
    s = await down.run((x) => x); // răspunsul AI se scrie după pasul care a creat alerta
    log.mockRestore();
    expect([s.ai, s.aiNote]).toEqual(['rules', 'lipsește ANTHROPIC_API_KEY']);
  }, 120_000);
});
