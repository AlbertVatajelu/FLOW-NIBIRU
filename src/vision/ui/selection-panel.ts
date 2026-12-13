/**
 * Inspectorul zonei selectate (Obsidian): antet, procentul mare, populația, starea, tendința pe 30 de minute,
 * graficul ultimelor 2 ore și trei file de context: General · Fluxuri · Impact FLOW.
 * Toate cifrele vin din furnizorii existenți (replay, mobilitate). Nimic din viitor, nicio predicție.
 * Scheletul DOM se construiește o singură dată; `render` reface conținutul doar când se schimbă
 * zona, pasul, varianta, seed-ul sau datele de mobilitate (schimbarea filei nu reconstruiește nimic).
 */
import type { ReplayDataProvider } from '../adapters/replay-adapter';
import type { ForecastDataProvider } from '../adapters/forecast-adapter';
import type { MobilityRun, StatusLevel, Variant } from '../core/types';
import { snapshot, zoneDiff } from '../core/snapshot';
import { STATUS_LABEL, THRESHOLDS, formatInt, formatPct, formatSigned, occupancyPct } from '../core/status';
import { stepClock } from '../core/timeline';
import { h } from './dom';

export interface PanelContext {
  replay: ReplayDataProvider;
  forecast: ForecastDataProvider;
  mobility: MobilityRun | null;
  mobilityError: string | null;
  order: number[];
  zoneNames: Record<string, string>;
  variant: Variant;
  seed: number;
  step: number;
  /** runda 2 (Agentul 6): mobilitatea ambelor variante pentru comparație; poate lipsi */
  mobilityAB?: { A: MobilityRun | null; B: MobilityRun | null };
  /** runda 2 (Agentul 6): modul de comparație; lipsă = comportamentul obișnuit */
  compare?: 'off' | 'split' | 'diff';
  /** FLOW: estimarea (ca la Operator): fila „Impact FLOW” (A față de B) se ascunde, ca să nu amestece estimarea cu adevărul */
  estimate?: boolean;
  /** FLOW: alertele nu ajung aici (telefonul): fără rândul „Alertă publică FLOW” */
  noAlerts?: boolean;
}

/** intrările și ieșirile unei zone dintr-o rulare de mobilitate: pe pasul curent și pe ultimele 30 min */
interface ZoneFlowSums { inStep: number; outStep: number; in30: number; out30: number; minutes: number }

type Tab = 'general' | 'flows' | 'impact';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'flows', label: 'Fluxuri' },
  { id: 'impact', label: 'Impact FLOW' },
];
/** 30 de minute = 6 pași de 5 minute */
const TREND_STEPS = 6;
/** fereastra graficului: ultimele 2 ore (24 de pași), până la pasul curent inclusiv */
const CHART_STEPS = 24;
const VARIANT_LABEL: Record<Variant, string> = { A: 'A · Fără FLOW', B: 'B · Cu FLOW' };

type Child = Node | string | null | undefined | false;

/** valoare lipsă: „—”, motivul în title și în text pentru cititoarele de ecran (niciodată 0) */
function na(reason: string): HTMLElement {
  return h('span', { class: 'fv-ins-na', title: reason }, '—', h('span', { class: 'fv-ins-sr' }, ` (${reason})`));
}

/** rând cheie/valoare într-un <dl> */
function kv(label: string, value: Child, opts: { title?: string; cls?: string } = {}): Node[] {
  return [h('dt', { title: opts.title }, label), h('dd', { class: opts.cls }, value)];
}

function signCls(n: number, goodWhenNegative = true): string {
  if (n === 0) return '';
  return (n < 0) === goodWhenNegative ? 'fv-ins-good' : 'fv-ins-bad';
}

export class SelectionPanel {
  readonly root: HTMLElement;
  private key = '';
  private isOpen = false;
  /** pe telefon panoul pornește compact (antet + cifra mare); „Detalii” îl extinde */
  private expanded = false;
  private tab: Tab = 'general';
  /** secțiunile de metodă deschise de utilizator rămân deschise când conținutul se reface */
  private readonly openDetails = new Set<string>();
  private readonly nameEl: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly heroEl: HTMLElement;
  private readonly moreBtn: HTMLButtonElement;
  private readonly tabBtns = {} as Record<Tab, HTMLButtonElement>;
  private readonly panes = {} as Record<Tab, HTMLElement>;

  constructor(private onClose: () => void) {
    this.nameEl = h('h2', { class: 'fv-ins-name', id: 'fv-ins-name' });
    this.metaEl = h('div', { class: 'fv-ins-meta' });
    const close = h('button', { class: 'fv-ins-close', type: 'button', 'aria-label': 'Închide detaliile zonei', title: 'Închide (Esc)', onClick: () => this.onClose() });
    close.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    this.heroEl = h('div', { class: 'fv-ins-hero' });
    this.moreBtn = h('button', { class: 'fv-ins-more', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'fv-ins-body', onClick: () => this.toggleExpanded() }, 'Detalii');

    const tablist = h('div', { class: 'fv-ins-tabs', role: 'tablist', 'aria-label': 'Informații despre zonă', onKeydown: (e: Event) => this.onTabKey(e as KeyboardEvent) });
    const body = h('div', { class: 'fv-ins-body', id: 'fv-ins-body' }, tablist);
    for (const t of TABS) {
      const btn = h('button', {
        class: 'fv-ins-tab', type: 'button', role: 'tab', id: `fv-ins-tab-${t.id}`, 'aria-controls': `fv-ins-pane-${t.id}`,
        'aria-selected': String(t.id === this.tab), tabindex: t.id === this.tab ? 0 : -1, onClick: () => this.setTab(t.id),
      }, t.label);
      const pane = h('div', { class: 'fv-ins-pane', role: 'tabpanel', id: `fv-ins-pane-${t.id}`, 'aria-labelledby': `fv-ins-tab-${t.id}` });
      pane.hidden = t.id !== this.tab;
      this.tabBtns[t.id] = btn; this.panes[t.id] = pane;
      tablist.append(btn); body.append(pane);
    }

    this.root = h('aside', { class: 'fv-panel fv-ins', 'aria-label': 'Detaliile zonei', 'aria-hidden': 'true', 'data-fv-occlude': '' },
      h('div', { class: 'fv-ins-grip', 'aria-hidden': 'true' }),
      h('header', { class: 'fv-ins-head' }, h('div', { class: 'fv-ins-eyebrow' }, 'Zonă selectată'), this.nameEl, this.metaEl, close),
      this.heroEl,
      this.moreBtn,
      body,
    );
    this.root.inert = true;
    // Spațiul pe un buton sau pe un rezumat din panou îl activează (nu pornește redarea, ca scurtătura globală)
    this.root.addEventListener('keydown', (e) => { if (e.key === ' ' && (e.target as HTMLElement).closest('button, summary')) e.stopPropagation(); });
    this.root.addEventListener('toggle', (e) => {
      const d = e.target as HTMLDetailsElement;
      const k = d.dataset?.k; if (!k) return;
      if (d.open) this.openDetails.add(k); else this.openDetails.delete(k);
    }, true);
  }

  render(zoneId: string | null, ctx: PanelContext) {
    const mid = (r: MobilityRun | null | undefined) => (r ? `${r.variant}${r.seed}` : '-');
    const cmp = ctx.compare === 'split' || ctx.compare === 'diff';
    const key = `${zoneId}|${ctx.variant}|${ctx.seed}|${ctx.step}|${mid(ctx.mobility)}|${ctx.mobilityError ?? ''}|${ctx.forecast.available}|${ctx.compare ?? ''}|${mid(ctx.mobilityAB?.A)}|${mid(ctx.mobilityAB?.B)}`;
    if (key === this.key) return;
    this.key = key;
    this.setOpen(!!zoneId);
    if (!zoneId) return;
    this.root.classList.toggle('fv-ins-cmp', cmp);
    this.tabBtns.general.textContent = cmp ? 'Comparație A/B' : 'General';
    if (cmp) { this.renderCompare(zoneId, ctx); return; }

    const { replay, variant, seed, step, order } = ctx;
    this.tabBtns.impact.hidden = !!ctx.estimate; // FLOW
    if (ctx.estimate && this.tab === 'impact') this.setTab('general');
    const zi = replay.zoneIndex(zoneId);
    const zone = replay.zones[zi];
    const s = snapshot(replay, variant, seed, step, order).find((x) => x.id === zoneId);
    if (!zone || !s) return;
    const occ = replay.run(variant, seed).series.occupancy;
    const name = ctx.zoneNames[zoneId] ?? zone.name;
    const t = stepClock(step);

    this.nameEl.textContent = name;
    this.metaEl.textContent = `${VARIANT_LABEL[variant]} · seed ${seed} · ${t.label}`;
    this.root.setAttribute('aria-label', `Zona selectată: ${name}`);

    // antetul cifrelor: procentul mare, starea (punct + text), populația din capacitate
    this.heroEl.replaceChildren(
      h('div', { class: 'fv-ins-hero-row' },
        h('span', { class: 'fv-ins-pct', title: 'Procent = 100 × ocupare / capacitate' }, formatPct(s.pct)),
        h('span', { class: 'fv-ins-state', 'data-l': String(s.level) }, h('i', { class: 'fv-ins-dot', 'aria-hidden': 'true' }), STATUS_LABEL[s.level])),
      h('div', { class: 'fv-ins-pop' }, h('b', {}, formatInt(s.occupancy)), ` din ${formatInt(s.capacity)} persoane`),
      h('div', { class: 'fv-ins-meter', role: 'img', 'aria-label': `${formatPct(s.pct)} din capacitate; praguri la ${THRESHOLDS.busy}% și ${THRESHOLDS.crowded}%` },
        h('i', { 'data-l': String(s.level), style: `width:${Math.min(100, s.pct).toFixed(1)}%` }),
        h('em', { style: `left:${THRESHOLDS.busy}%` }), h('em', { style: `left:${THRESHOLDS.crowded}%` })),
    );

    this.panes.general.replaceChildren(...this.generalPane(ctx, zoneId, zi, zone.capacityPersons, occ, s.level));
    this.panes.flows.replaceChildren(...this.flowsPane(ctx, zoneId, zi, occ));
    this.panes.impact.replaceChildren(...this.impactPane(ctx, zoneId, zi));
  }

  // ---------------------------------------------------------------- General
  private generalPane(ctx: PanelContext, zoneId: string, zi: number, cap: number, occ: number[][], level: StatusLevel): Node[] {
    const { replay, variant, seed, step } = ctx;
    const back = Math.max(0, step - TREND_STEPS);
    const mins = (step - back) * 5;
    const trend: Node = step === 0
      ? h('p', { class: 'fv-ins-trend' }, na('primul pas al replay-ului: nu există istoric'), ' în ultimele 30 min')
      : (() => {
        const d = occ[step][zi] - occ[back][zi];
        return h('p', { class: 'fv-ins-trend', title: `Ocuparea la ${stepClock(step).clock} minus ocuparea la ${stepClock(back).clock} (${step - back === 1 ? '1 pas' : `${step - back} pași`} de 5 min)` },
          h('b', { class: d > 0 ? 'fv-ins-up' : d < 0 ? 'fv-ins-down' : '' }, formatSigned(d)), ` în ultimele ${mins} min`);
      })();

    let alert: Child;
    if (variant === 'A') alert = h('span', { class: 'fv-ins-muted', title: 'Varianta A nu are aplicație: fără alerte publice.' }, 'nu se aplică (A)');
    else {
      const a = replay.activeAlerts('B', seed, step).find((x) => x.zoneId === zoneId);
      alert = a ? h('span', { class: 'fv-ins-alert' }, h('i', { class: 'fv-ins-dot', 'aria-hidden': 'true' }), `activă ${stepClock(a.step).clock}–${stepClock(a.untilStep).clock}`) : 'niciuna acum';
    }

    const fc = ctx.forecast;
    return [
      trend,
      this.chart(occ, zi, cap, step, level),
      ...(ctx.noAlerts ? [] : [h('dl', { class: 'fv-ins-kv' }, ...kv('Alertă publică FLOW', alert, { title: 'Alerta publică din replay (varianta B), activă la pasul curent' }))]), // FLOW
      this.details('m-general', 'Cum se calculează',
        h('p', {}, `Procent = 100 × ocupare / capacitate. Liber sub ${THRESHOLDS.busy}%, Aglomerat de la ${THRESHOLDS.busy}%, Foarte aglomerat de la ${THRESHOLDS.crowded}%.`),
        h('p', {}, 'Cifrele sunt ale pasului întreg de 5 minute din replay (date sintetice). Graficul arată ultimele 2 ore până la pasul curent; nu conține valori din viitor.')),
      h('p', { class: 'fv-ins-foot', title: fc.available ? 'Prognoza se vede în stratul Prognoză.' : fc.reason },
        fc.available ? 'Prognoza: în stratul Prognoză.' : 'Prognoză indisponibilă', fc.available ? null : h('span', { class: 'fv-ins-sr' }, `: ${fc.reason}`)),
    ];
  }

  /** grafic SVG ușor: ultimele 2 ore până la pasul curent, praguri 60/85, banda ultimelor 30 min, marcajul „acum” */
  private chart(occ: number[][], zi: number, cap: number, step: number, level: StatusLevel, other?: { occ: number[][]; label: string; mainLabel: string }): HTMLElement {
    const W = 320, H = 124, L = 32, R = 10, T = 10, B = 18;
    const pw = W - L - R, ph = H - T - B;
    const s0 = step - CHART_STEPS; // marginea stângă a axei (poate fi înainte de 16:00 la începutul serii)
    const first = Math.max(0, s0);
    const pcts: number[] = [], pcts2: number[] = [];
    for (let k = first; k <= step; k++) pcts.push(occupancyPct(occ[k][zi], cap));
    if (other) for (let k = first; k <= step; k++) pcts2.push(occupancyPct(other.occ[k][zi], cap));
    const yMax = Math.max(100, ...pcts, ...pcts2) * 1.04;
    const x = (k: number) => L + ((k - s0) / CHART_STEPS) * pw;
    const y = (p: number) => T + ph - (p / yMax) * ph;
    const f = (n: number) => n.toFixed(1);
    const line = 'M' + pcts.map((p, i) => `${f(x(first + i))},${f(y(p))}`).join('L');
    const base = T + ph;
    const area = `${line}L${f(x(step))},${f(base)}L${f(x(first))},${f(base)}Z`;
    const now = pcts[pcts.length - 1];
    const startClock = stepClock(first).clock, nowClock = stepClock(step).clock;
    const thr = (p: number, cls: string) => `<line class="fv-ins-thr ${cls}" x1="${L}" x2="${W - R}" y1="${f(y(p))}" y2="${f(y(p))}"/><text class="fv-ins-axis" x="${L - 5}" y="${f(y(p) + 3.5)}" text-anchor="end">${p}%</text>`;
    const bandFrom = x(Math.max(first, step - TREND_STEPS));
    const band = step > 0 ? `<rect class="fv-ins-band" x="${f(bandFrom)}" y="${T}" width="${f(x(step) - bandFrom)}" height="${ph}"><title>Ultimele ${(step - Math.max(first, step - TREND_STEPS)) * 5} min</title></rect>` : '';
    const line2 = other && pcts2.length ? 'M' + pcts2.map((p, i) => `${f(x(first + i))},${f(y(p))}`).join('L') : '';
    const label = other
      ? `Ocuparea în ultimele 2 ore: ${other.mainLabel} ${formatPct(now)} acum, ${other.label} ${formatPct(pcts2[pcts2.length - 1])} acum (${nowClock}). Praguri la ${THRESHOLDS.busy}% și ${THRESHOLDS.crowded}%.`
      : `Ocuparea în ultimele 2 ore: ${formatPct(pcts[0])} la ${startClock}, ${formatPct(now)} acum (${nowClock}). Praguri la ${THRESHOLDS.busy}% și ${THRESHOLDS.crowded}%.`;
    const wrap = h('div', { class: 'fv-ins-chart' });
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${label}" focusable="false">
      <defs><linearGradient id="fv-ins-grad" x1="0" y1="0" x2="0" y2="1"><stop class="fv-ins-g0" offset="0"/><stop class="fv-ins-g1" offset="1"/></linearGradient></defs>
      ${band}
      <line class="fv-ins-base" x1="${L}" x2="${W - R}" y1="${base}" y2="${base}"/>
      ${thr(THRESHOLDS.busy, 'fv-ins-thr-busy')}${thr(THRESHOLDS.crowded, 'fv-ins-thr-crowded')}
      <path class="fv-ins-area" d="${area}" fill="url(#fv-ins-grad)"/>
      ${line2 ? `<path class="fv-ins-line2" d="${line2}"/><circle class="fv-ins-now2" cx="${f(x(step))}" cy="${f(y(pcts2[pcts2.length - 1]))}" r="2.5"/>` : ''}
      <path class="fv-ins-line" d="${line}"/>
      <circle class="fv-ins-halo" data-l="${level}" cx="${f(x(step))}" cy="${f(y(now))}" r="7"/>
      <circle class="fv-ins-now" data-l="${level}" cx="${f(x(step))}" cy="${f(y(now))}" r="3.5"/>
      ${step - first >= 8 ? `<text class="fv-ins-axis" x="${f(x(first))}" y="${H - 5}" text-anchor="${s0 < 0 ? 'middle' : 'start'}">${startClock}</text>` : ''}
      <text class="fv-ins-axis fv-ins-axis-now" x="${W - R}" y="${H - 5}" text-anchor="end">acum · ${nowClock}</text>
    </svg>`;
    if (other) wrap.append(h('div', { class: 'fv-ins-legend', 'aria-hidden': 'true' },
      h('span', { class: 'fv-ins-key fv-ins-key-main' }, other.mainLabel), h('span', { class: 'fv-ins-key fv-ins-key-other' }, other.label)));
    return wrap;
  }

  // ---------------------------------------------------------------- Comparație A/B (ecran împărțit sau diferență)
  /** mobilitatea unei variante: din `mobilityAB` (runda 2) sau, dacă lipsește, din `mobility` când e chiar acea variantă */
  private mobFor(ctx: PanelContext, v: Variant): { run: MobilityRun | null; why: string } {
    const r = ctx.mobilityAB ? ctx.mobilityAB[v] : (ctx.mobility?.variant === v ? ctx.mobility : null);
    if (r && r.variant === v && r.seed === ctx.seed) return { run: r, why: '' };
    if (!ctx.mobilityAB && !r) return { run: null, why: `mobilitatea variantei ${v} nu e încărcată în acest mod` };
    return { run: null, why: ctx.mobilityError ? `exportul de mobilitate ${v} lipsește: ${ctx.mobilityError}` : `mobilitatea variantei ${v} se încarcă` };
  }

  /** intrări (din alte zone + din afara festivalului) și ieșiri (spre alte zone + din festival), fiecare din propria rulare */
  private zoneFlows(m: MobilityRun, zoneId: string, step: number): ZoneFlowSums | null {
    const mi = m.zones.indexOf(zoneId), OUT = m.zones.length;
    if (mi < 0 || !m.odPerStep[step]) return null;
    const per = (k: number) => {
      const od = m.odPerStep[k]; let i = 0, o = 0;
      for (let j = 0; j <= OUT; j++) { if (j === mi) continue; i += od[j][mi]; o += od[mi][j]; }
      return [i, o];
    };
    const [inStep, outStep] = per(step);
    const w0 = Math.max(0, step - TREND_STEPS + 1);
    let in30 = 0, out30 = 0;
    for (let k = w0; k <= step; k++) { const [i, o] = per(k); in30 += i; out30 += o; }
    return { inStep, outStep, in30, out30, minutes: (step - w0 + 1) * 5 };
  }

  private renderCompare(zoneId: string, ctx: PanelContext) {
    const { replay, seed, step, order } = ctx;
    const zi = replay.zoneIndex(zoneId);
    const zone = replay.zones[zi];
    const sA = snapshot(replay, 'A', seed, step, order).find((x) => x.id === zoneId);
    const sB = snapshot(replay, 'B', seed, step, order).find((x) => x.id === zoneId);
    if (!zone || !sA || !sB) return;
    const name = ctx.zoneNames[zoneId] ?? zone.name;
    const d = zoneDiff(replay, seed, step, zoneId);
    this.nameEl.textContent = name;
    this.metaEl.textContent = `A/B · seed ${seed} · ${stepClock(step).label} · capacitate ${formatInt(zone.capacityPersons)}`;
    this.root.setAttribute('aria-label', `Zona selectată: ${name}, comparație A și B`);

    const col = (v: Variant, s: typeof sA) => h('div', { class: 'fv-ins-abcol', 'data-v': v },
      h('div', { class: 'fv-ins-ablabel' }, VARIANT_LABEL[v]),
      h('div', { class: 'fv-ins-abpct', title: 'Procent = 100 × ocupare / capacitate' }, formatPct(s.pct)),
      h('div', { class: 'fv-ins-state fv-ins-state-sm', 'data-l': String(s.level) }, h('i', { class: 'fv-ins-dot', 'aria-hidden': 'true' }), STATUS_LABEL[s.level]),
      h('div', { class: 'fv-ins-abpop' }, h('b', {}, formatInt(s.occupancy)), ' persoane'));
    const verdict = d.diff < 0 ? 'mai puțină lume cu FLOW' : d.diff > 0 ? 'mai multă lume cu FLOW' : 'aceeași ocupare';
    this.heroEl.replaceChildren(
      h('div', { class: 'fv-ins-ab' }, col('A', sA), col('B', sB)),
      h('p', { class: 'fv-ins-abdiff', title: 'B − A la același pas și același seed (valori reale din replay)' },
        'B față de A: ',
        h('b', { class: signCls(d.diff) }, `${formatSigned(d.diff)} persoane (${formatSigned(d.ppDiff, 1)} pp)`),
        ` · ${verdict}`),
    );

    // tabelul A | B | B − A: expunere, intrări/ieșiri (fiecare din propria rulare), recomandări (doar B)
    const mA = this.mobFor(ctx, 'A'), mB = this.mobFor(ctx, 'B');
    const fA = mA.run ? this.zoneFlows(mA.run, zoneId, step) : null;
    const fB = mB.run ? this.zoneFlows(mB.run, zoneId, step) : null;
    const whyA = mA.why || 'zona nu apare în exportul de mobilitate A', whyB = mB.why || 'zona nu apare în exportul de mobilitate B';
    const minutes = fA?.minutes ?? fB?.minutes ?? Math.min(TREND_STEPS, step + 1) * 5;
    const cell = (v: number | null, why: string, signed = false) => h('td', {}, v === null ? na(why) : signed ? formatSigned(v) : formatInt(v));
    const diffCell = (a: number | null, b: number | null, cls = '') => h('td', { class: cls || undefined }, a === null || b === null ? na('lipsește una dintre variante') : formatSigned(b - a));
    const row = (label: string, a: number | null, b: number | null, opts: { title?: string; goodNeg?: boolean } = {}) => h('tr', {},
      h('th', { scope: 'row', title: opts.title }, label), cell(a, whyA), cell(b, whyB),
      diffCell(a, b, opts.goodNeg && a !== null && b !== null ? signCls(b - a) : ''));
    const expA = replay.run('A', seed).zoneExposurePersonMin[zi], expB = replay.run('B', seed).zoneExposurePersonMin[zi];
    const expTitle = `Persoane-minute petrecute în zonă cât zona era la ≥ ${THRESHOLDS.crowded}%, pe toată ziua (replay complet)`;
    const inTitle = 'Sosiri din alte zone + intrări în festival direct în această zonă';
    const outTitle = 'Plecări spre alte zone + ieșiri din festival din această zonă';

    // recomandările: doar B
    const red = mB.run?.redirect ?? null, bi = mB.run ? mB.run.zones.indexOf(zoneId) : -1;
    let recStep: Child, recCum: Child;
    if (red && bi >= 0) {
      let sd = 0, sc = 0;
      for (let k = 0; k <= step; k++) { sd += red.decisions[k][bi]; sc += red.chosen[k][bi]; }
      recStep = `${formatInt(red.chosen[step][bi])} din ${formatInt(red.decisions[step][bi])}`;
      recCum = `${formatInt(sc)} din ${formatInt(sd)}`;
    } else { recStep = na(mB.why || 'exportul nu conține deciziile de recomandare'); recCum = na(mB.why || 'exportul nu conține deciziile de recomandare'); }
    const naA = () => h('td', {}, na('nu se aplică: varianta A nu are aplicație, deci nici recomandări'));

    const table = h('table', { class: 'fv-ins-table fv-ins-table-ab' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'fv-ins-sr' }, 'Indicator')), h('th', { scope: 'col' }, 'A'), h('th', { scope: 'col' }, 'B'), h('th', { scope: 'col' }, 'B − A'))),
      h('tbody', {},
        row(`Pers.-min ≥ ${THRESHOLDS.crowded}% (zi)`, expA, expB, { title: expTitle, goodNeg: true }),
        row('Intrări · pas', fA?.inStep ?? null, fB?.inStep ?? null, { title: `${inTitle}, în pasul de 5 min` }),
        row('Ieșiri · pas', fA?.outStep ?? null, fB?.outStep ?? null, { title: `${outTitle}, în pasul de 5 min` }),
        row(`Intrări · ${minutes} min`, fA?.in30 ?? null, fB?.in30 ?? null, { title: `${inTitle}, ultimele ${minutes} min` }),
        row(`Ieșiri · ${minutes} min`, fA?.out30 ?? null, fB?.out30 ?? null, { title: `${outTitle}, ultimele ${minutes} min` }),
        h('tr', {}, h('th', { scope: 'row', title: 'Câți au urmat recomandarea din câte decizii cu recomandare, luate în această zonă' }, 'Recom. urmate · pas'), naA(), h('td', {}, recStep), h('td', {}, na('fără termen de comparație în A'))),
        h('tr', {}, h('th', { scope: 'row', title: 'Sumă de la 16:00 până la pasul curent' }, 'Recom. · de la 16:00'), naA(), h('td', {}, recCum), h('td', {}, na('fără termen de comparație în A')))));

    const occA = replay.run('A', seed).series.occupancy, occB = replay.run('B', seed).series.occupancy;
    this.panes.general.replaceChildren(
      table,
      this.chart(occB, zi, zone.capacityPersons, step, sB.level, { occ: occA, label: 'A · Fără FLOW', mainLabel: 'B · Cu FLOW' }),
      this.details('m-compare', 'Ce înseamnă diferența',
        h('p', {}, 'B − A la același pas și același seed: valori reale din replay, fără selecție favorabilă. Minus înseamnă mai puțină lume sau mai puțină expunere în varianta cu FLOW.'),
        h('p', {}, 'Intrările și ieșirile vin din exportul de mobilitate al fiecărei variante (propria rulare). Schimbările de zonă sunt instantanee în model; nu sunt traversări observate.'),
        h('p', {}, 'O zonă poate ieși mai aglomerată cu FLOW; efectul pe tot festivalul se judecă separat. Recomandările există doar în B.')),
    );
    this.panes.flows.replaceChildren(...this.flowsPane(ctx, zoneId, zi, replay.run(ctx.variant, seed).series.occupancy));
    this.panes.impact.replaceChildren(...this.impactPane(ctx, zoneId, zi));
  }

  // ---------------------------------------------------------------- Fluxuri
  private flowsPane(ctx: PanelContext, zoneId: string, zi: number, occ: number[][]): Node[] {
    const m = ctx.mobility, { step } = ctx;
    const unavailable = (text: string) => [h('p', { class: 'fv-ins-empty' }, text)];
    if (!m) return unavailable(ctx.mobilityError ? `Fluxurile nu sunt disponibile: ${ctx.mobilityError}. Ocuparea rămâne afișată.` : 'Fluxurile se încarcă…');
    if (m.variant !== ctx.variant || m.seed !== ctx.seed) return unavailable('Fluxurile pentru această variantă și acest seed se încarcă…');
    // indicii matricei OD urmează `mobility.zones` (după ID); ultimul index = în afara festivalului
    const mi = m.zones.indexOf(zoneId);
    const OUT = m.zones.length;
    if (mi < 0 || !m.odPerStep[step]) return unavailable('Zona sau pasul nu apar în exportul de mobilitate.');

    const per = (k: number) => {
      const od = m.odPerStep[k];
      let fromZones = 0, toZones = 0;
      for (let j = 0; j < OUT; j++) { if (j === mi) continue; fromZones += od[j][mi]; toZones += od[mi][j]; }
      const entries = od[OUT][mi], exits = od[mi][OUT];
      return { fromZones, toZones, entries, exits, net: fromZones + entries - toZones - exits };
    };
    const cur = per(step);
    const w0 = Math.max(0, step - TREND_STEPS + 1);
    const win = { fromZones: 0, toZones: 0, entries: 0, exits: 0, net: 0 };
    for (let k = w0; k <= step; k++) { const p = per(k); win.fromZones += p.fromZones; win.toZones += p.toZones; win.entries += p.entries; win.exits += p.exits; win.net += p.net; }
    const winLabel = `Ultimele ${(step - w0 + 1) * 5} min`;

    const row = (label: string, a: number, b: number, signed = false, title?: string) => h('tr', { class: signed ? 'fv-ins-net' : undefined },
      h('th', { scope: 'row', title }, label),
      h('td', { class: signed ? signCls(a, false) : undefined }, signed ? formatSigned(a) : formatInt(a)),
      h('td', { class: signed ? signCls(b, false) : undefined }, signed ? formatSigned(b) : formatInt(b)));
    const table = h('table', { class: 'fv-ins-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'fv-ins-sr' }, 'Mișcare')), h('th', { scope: 'col' }, 'Acest pas'), h('th', { scope: 'col' }, winLabel))),
      h('tbody', {},
        row('Sosiri din alte zone', cur.fromZones, win.fromZones),
        row('Plecări spre alte zone', cur.toZones, win.toZones),
        row('Intrări în festival', cur.entries, win.entries, false, 'Persoane care au intrat în festival direct în această zonă'),
        row('Ieșiri din festival', cur.exits, win.exits, false, 'Persoane care au părăsit festivalul din această zonă'),
        row('Schimbare netă', cur.net, win.net, true, 'Sosiri + intrări − plecări − ieșiri')));

    // principalele origini și destinații în acest pas (fără zona însăși și fără exteriorul festivalului)
    const nameOf = (j: number) => ctx.zoneNames[m.zones[j]] ?? m.zones[j];
    const od = m.odPerStep[step];
    const top = (vals: { j: number; n: number }[]) => vals.filter((v) => v.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);
    const ins = top(m.zones.map((_, j) => ({ j, n: j === mi ? 0 : od[j][mi] })));
    const outs = top(m.zones.map((_, j) => ({ j, n: j === mi ? 0 : od[mi][j] })));
    const max = Math.max(1, ...ins.map((v) => v.n), ...outs.map((v) => v.n));
    const list = (title: string, vals: { j: number; n: number }[], empty: string) => h('div', { class: 'fv-ins-od' },
      h('div', { class: 'fv-ins-sub' }, title),
      vals.length
        ? h('ol', {}, ...vals.map((v) => h('li', {},
          h('span', { class: 'fv-ins-od-name', title: nameOf(v.j) }, nameOf(v.j)),
          h('span', { class: 'fv-ins-od-n' }, formatInt(v.n)),
          h('i', { class: 'fv-ins-od-bar', 'aria-hidden': 'true', style: `width:${((100 * v.n) / max).toFixed(1)}%` }))))
        : h('p', { class: 'fv-ins-muted' }, empty));

    // verificarea identității: ocupare(s) − ocupare(s−1) = intrări − ieșiri din matricea OD a pasului s
    const occDiff = occ[step][zi] - (step > 0 ? occ[step - 1][zi] : 0);
    const ok = occDiff === cur.net;
    return [
      table,
      h('div', { class: 'fv-ins-odgrid' },
        list('Origini principale · acest pas', ins, 'nicio sosire din alte zone'),
        list('Destinații principale · acest pas', outs, 'nicio plecare spre alte zone')),
      this.details('m-flows', 'Despre fluxuri',
        h('p', {}, 'Din exportul de mobilitate (matricea origine–destinație pe pași de 5 minute) al aceleiași variante și al aceluiași seed.'),
        h('p', {}, 'Schimbările de zonă sunt instantanee în model; nu sunt traversări pietonale observate.'),
        h('p', { class: ok ? undefined : 'fv-ins-bad' }, ok
          ? `Verificat la acest pas: schimbarea netă ${formatSigned(cur.net)} = ocuparea acum − ocuparea la pasul anterior.`
          : `Neconcordanță la acest pas: schimbarea netă ${formatSigned(cur.net)}, dar ocuparea s-a schimbat cu ${formatSigned(occDiff)}.`)),
    ];
  }

  // ---------------------------------------------------------------- Impact FLOW
  private impactPane(ctx: PanelContext, zoneId: string, zi: number): Node[] {
    const { replay, variant, seed, step } = ctx;
    const d = zoneDiff(replay, seed, step, zoneId);
    const vRow = (v: Variant, n: number, p: number) => h('tr', { class: v === variant ? 'fv-ins-cur' : undefined },
      h('th', { scope: 'row', title: v === variant ? 'Varianta afișată acum pe hartă' : undefined }, VARIANT_LABEL[v], v === variant ? h('span', { class: 'fv-ins-sr' }, ' (afișată acum)') : null),
      h('td', {}, formatInt(n)), h('td', {}, formatPct(p)));
    const abTable = h('table', { class: 'fv-ins-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'fv-ins-sr' }, 'Varianta')), h('th', { scope: 'col' }, 'Persoane'), h('th', { scope: 'col' }, 'Ocupare'))),
      h('tbody', {},
        vRow('A', d.a, d.pctA),
        vRow('B', d.b, d.pctB),
        h('tr', { class: 'fv-ins-net' }, h('th', { scope: 'row', title: 'B − A la același pas și același seed' }, 'Diferența B − A'),
          h('td', { class: signCls(d.diff) }, formatSigned(d.diff)),
          h('td', { class: signCls(d.ppDiff) }, `${formatSigned(d.ppDiff, 1)} pp`))));

    // recomandările FLOW (doar B): deciziile luate din această zonă cu recomandare și câți au urmat-o
    const recRows: Node[] = [];
    const m = ctx.mobility;
    if (variant === 'A') {
      recRows.push(...kv('Recomandări', h('span', { class: 'fv-ins-muted', title: 'Varianta A nu are aplicație: fără recomandări.' }, 'nu se aplică (A)')));
    } else {
      const mi = m ? m.zones.indexOf(zoneId) : -1;
      const red = m && m.variant === 'B' && m.seed === seed && mi >= 0 ? m.redirect : null;
      if (!red) {
        const why = !m ? (ctx.mobilityError ? `exportul de mobilitate lipsește: ${ctx.mobilityError}` : 'exportul de mobilitate se încarcă') : 'exportul nu conține deciziile de recomandare pentru această zonă';
        recRows.push(...kv('Decizii cu recomandare · pas', na(why)), ...kv('Au urmat recomandarea · pas', na(why)));
      } else {
        let sumDec = 0, sumCh = 0;
        for (let k = 0; k <= step; k++) { sumDec += red.decisions[k][mi]; sumCh += red.chosen[k][mi]; }
        const titleZ = 'Decizii luate de persoane aflate în această zonă, cu o recomandare FLOW activă';
        recRows.push(
          ...kv('Decizii cu recomandare · pas', formatInt(red.decisions[step][mi]), { title: titleZ }),
          ...kv('Au urmat recomandarea · pas', formatInt(red.chosen[step][mi])),
          ...kv('Au urmat · de la 16:00', `${formatInt(sumCh)} din ${formatInt(sumDec)}`, { title: 'Sumă pe pașii de la începutul replay-ului până la pasul curent' }),
        );
      }
    }

    // expunerea zilnică ≥ 85% (persoane-minute), A față de B, același seed
    const expA = replay.run('A', seed).zoneExposurePersonMin[zi], expB = replay.run('B', seed).zoneExposurePersonMin[zi];
    const expD = expB - expA;
    const expRel = expA > 0
      ? h('span', { class: 'fv-ins-muted' }, ` (${formatSigned((100 * expD) / expA, 1)}%)`)
      : h('span', { class: 'fv-ins-muted', title: 'A are expunere 0: procentul relativ nu se poate calcula' }, ' (— %)');
    const expTitle = `Persoane-minute petrecute în zonă cât zona era la ≥ ${THRESHOLDS.crowded}%, pe toată ziua (replay complet)`;

    return [
      abTable,
      h('div', { class: 'fv-ins-sub' }, 'Recomandări FLOW'),
      h('dl', { class: 'fv-ins-kv' }, ...recRows),
      h('div', { class: 'fv-ins-sub', title: expTitle }, `Expunere ≥ ${THRESHOLDS.crowded}% · ziua întreagă`),
      h('dl', { class: 'fv-ins-kv' },
        ...kv(VARIANT_LABEL.A, `${formatInt(expA)} pers.-min`, { title: expTitle }),
        ...kv(VARIANT_LABEL.B, `${formatInt(expB)} pers.-min`, { title: expTitle }),
        ...kv('Diferența B − A', h('span', {}, h('span', { class: signCls(expD) }, formatSigned(expD)), expRel))),
      this.details('m-impact', 'Metodă',
        h('p', {}, 'A și B la același pas și același seed: diferențe reale din replay, fără selecție favorabilă.'),
        h('p', {}, 'O zonă poate ieși mai aglomerată cu FLOW; efectul pe tot festivalul se judecă separat.'),
        h('p', {}, 'Destinația exactă a fiecărei redirecționări nu e în export; nu o desenăm ca traseu real.')),
    ];
  }

  // ---------------------------------------------------------------- utilitare
  private details(k: string, summary: string, ...content: Child[]): HTMLElement {
    const d = h('details', { class: 'fv-ins-method', 'data-k': k }, h('summary', {}, summary), ...content);
    d.open = this.openDetails.has(k);
    return d;
  }

  private setOpen(open: boolean) {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.root.classList.toggle('fv-open', open);
    this.root.setAttribute('aria-hidden', String(!open));
    this.root.inert = !open;
    // anunță etichetele/camera că dreptunghiul acoperit s-a schimbat (panoul se deschide prin transform, fără resize)
    this.root.dispatchEvent(new CustomEvent('fv-occlude-change', { bubbles: true }));
  }

  private setTab(tab: Tab, focus = false) {
    this.tab = tab;
    for (const t of TABS) {
      const on = t.id === tab;
      const b = this.tabBtns[t.id];
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      this.panes[t.id].hidden = !on;
    }
    if (focus) this.tabBtns[tab].focus();
  }

  private onTabKey(e: KeyboardEvent) {
    const i = TABS.findIndex((t) => t.id === this.tab), n = TABS.length;
    const j = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (j < 0) return;
    // săgețile/Home/End aparțin filelor aici, nu cronologiei
    e.preventDefault(); e.stopPropagation();
    this.setTab(TABS[j].id, true);
  }

  private toggleExpanded() {
    this.expanded = !this.expanded;
    this.root.classList.toggle('fv-expanded', this.expanded);
    this.moreBtn.textContent = this.expanded ? 'Mai puțin' : 'Detalii';
    this.moreBtn.setAttribute('aria-expanded', String(this.expanded));
  }

  dispose() { this.root.remove(); }
}
