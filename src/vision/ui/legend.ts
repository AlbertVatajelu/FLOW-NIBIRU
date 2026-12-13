/**
 * Legenda (Obsidian): implicit doar cele trei stări, cu punct și text (Liber / Aglomerat / Foarte aglomerat).
 * Detaliile (pragurile 60 / 85 %, ce înseamnă culorile în modul curent, straturile active, sursa datelor) stau
 * într-un popover mic, deschis din butonul (i). Atribuirea OpenStreetMap rămâne mereu vizibilă.
 */
import type { LayerToggles } from '../core/types';
import { STATUS_COLOR, STATUS_LABEL, THRESHOLDS } from '../core/status';
import { STYLE } from '../rendering/style';
import { h, Listeners } from './dom';
import { SPATIAL_MAX_DENSITY } from '../crowds/density';

const dot = (color: string) => h('span', { class: 'fv-lg-dot', style: `--c:${color}`, 'aria-hidden': 'true' });

export class Legend {
  readonly root: HTMLElement;
  private items = h('ul', { class: 'fv-lg-items' });
  private info: HTMLButtonElement;
  private pop: HTMLElement;
  private popBody = h('div', { class: 'fv-lg-pop-body' });
  private ls = new Listeners();
  private key = '';

  constructor() {
    const popId = `fv-lg-pop-${Math.random().toString(36).slice(2, 8)}`;
    this.info = h('button', { class: 'fv-lg-info', type: 'button', title: 'Ce înseamnă culorile', 'aria-label': 'Detalii despre legendă', 'aria-expanded': 'false', 'aria-controls': popId, onClick: () => this.toggle() }, 'i');
    this.pop = h('div', { class: 'fv-lg-pop', id: popId, role: 'group', 'aria-label': 'Detalii legendă', hidden: true }, this.popBody);
    const attr = h('a', { class: 'fv-lg-attr', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer', title: 'Date cartografice: © colaboratorii OpenStreetMap (ODbL)' }, '© OpenStreetMap');
    this.root = h('div', { class: 'fv-legend fv-lg', role: 'note', 'aria-label': 'Legendă', 'data-fv-occlude': true },
      h('div', { class: 'fv-lg-row' }, this.items, this.info), attr, this.pop);
    this.ls.on(document, 'pointerdown', ((e: PointerEvent) => { if (!this.pop.hidden && !this.root.contains(e.target as Node)) this.toggle(false); }) as EventListener, true);
    this.ls.on(this.root, 'keydown', ((e: KeyboardEvent) => { if (e.key === 'Escape' && !this.pop.hidden) { e.stopPropagation(); this.toggle(false); this.info.focus(); } }) as EventListener);
  }

  private toggle(open?: boolean) {
    const v = open ?? !!this.pop.hidden;
    this.pop.hidden = !v;
    this.info.setAttribute('aria-expanded', String(v));
    this.info.classList.toggle('fv-on', v);
  }

  /**
   * `mode` (opțional): modul afișat. Dacă lipsește, legenda citește aspectul desenat de scenă (atributul
   * `data-look` al canvasului): pe hartă ocuparea e codificată prin umplere, în 3D prin înălțimea pereților.
   * Apelată la fiecare cadru: reface DOM-ul doar când se schimbă ceva.
   */
  render(o: { personsPerParticle: number; layers: LayerToggles; compare: string; variant: string; mode?: string }) {
    const look = o.mode ?? this.root.closest('.fv-root')?.querySelector<HTMLCanvasElement>('canvas.fv-canvas')?.dataset.look ?? '3d';
    const map = look === 'map';
    const L = o.layers;
    const key = `${o.personsPerParticle}|${o.compare}|${map}|${L.occupancy}|${L.crowd}|${L.movement}|${L.recommendations}|${L.spatialHeatmap}`;
    if (key === this.key) return; this.key = key;
    const diff = o.compare === 'diff';
    const { busy, crowded } = THRESHOLDS;

    // rândul vizibil: trei stări (sau, în modul diferență, cele două sensuri ale diferenței)
    this.items.replaceChildren(...(diff
      ? [h('li', {}, dot(STYLE.diff.less), 'B mai puțini'), h('li', {}, dot(STYLE.diff.more), 'B mai mulți')]
      : STATUS_LABEL.map((t, i) => h('li', {}, dot(STATUS_COLOR[i]), t))));
    this.root.setAttribute('aria-label', diff ? 'Legendă: diferența B − A' : 'Legendă: starea zonelor');

    // detaliile din popover
    const body: (Node | string)[] = [
      h('div', { class: 'fv-lg-h' }, 'Stare zonă · % din capacitate'),
      h('ul', { class: 'fv-lg-list' },
        h('li', {}, dot(STATUS_COLOR[0]), h('b', {}, STATUS_LABEL[0]), h('span', {}, `sub ${busy}%`)),
        h('li', {}, dot(STATUS_COLOR[1]), h('b', {}, STATUS_LABEL[1]), h('span', {}, `${busy}–${crowded}%`)),
        h('li', {}, dot(STATUS_COLOR[2]), h('b', {}, STATUS_LABEL[2]), h('span', {}, `${crowded}% și peste`))),
    ];
    if (diff) body.push(
      h('div', { class: 'fv-lg-h' }, 'Diferența B − A'),
      h('ul', { class: 'fv-lg-list' },
        h('li', {}, dot(STYLE.diff.less), h('b', {}, 'B mai puțini'), h('span', {}, 'decât A')),
        h('li', {}, dot(STYLE.diff.more), h('b', {}, 'B mai mulți'), h('span', {}, 'decât A'))),
      h('p', {}, 'Aceeași oră și același seed; culoarea arată diferența, nu starea.'));
    else if (L.occupancy) body.push(h('p', {}, map
      ? 'Pe hartă: culoarea zonei = starea; umplerea e mai intensă cu cât ocuparea e mai mare.'
      : 'În 3D: culoarea = starea; înălțimea pereților de lumină = ocuparea (100% ≈ 28 m).'));
    const extra: Node[] = [];
    if (L.movement) extra.push(h('li', {}, dot(STYLE.movement), h('span', {}, 'Fluxuri între zone (model; trasee ilustrative)')));
    if (L.recommendations) extra.push(h('li', {}, dot(STYLE.flow), h('span', {}, 'Alertă FLOW / au urmat recomandarea')));
    if (extra.length) body.push(h('div', { class: 'fv-lg-h' }, 'Straturi active'), h('ul', { class: 'fv-lg-list fv-lg-list-1' }, ...extra));
    if (L.crowd) body.push(h('p', {}, `1 punct ≈ ${o.personsPerParticle} persoane. Punctele sunt ilustrative, nu traiectorii reale.`));
    if (L.spatialHeatmap) body.push(
      h('div', { class: 'fv-lg-ramp' }, h('span', { style: `background:linear-gradient(90deg, ${STYLE.spatialRamp.join(', ')})` }), h('small', {}, '0'), h('small', {}, `${SPATIAL_MAX_DENSITY.toLocaleString('ro-RO')} pers./m²`)),
      h('p', {}, 'Densitate spațială: interpolare ilustrativă din valorile pe zone (nucleu gaussian), nu o măsurare spațială.'));
    body.push(h('p', { class: 'fv-lg-src' }, 'Sursa: replay din modelul FLOW (date sintetice), pași de 5 minute. Înălțimile clădirilor sunt estimate. Hartă: © OpenStreetMap.'));
    this.popBody.replaceChildren(...body);
  }

  dispose() { this.ls.clear(); this.root.remove(); }
}
