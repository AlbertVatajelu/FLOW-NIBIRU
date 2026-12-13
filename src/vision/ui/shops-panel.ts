/**
 * Directorul „Magazine” (grupele din legenda oficială NIBIRU 2026, cu căutare) și fișa magazinului selectat.
 * Accesibil: dialog nemodal cu titlu, căutare etichetată, listă navigabilă cu săgețile, Esc închide,
 * focalizarea revine pe butonul care l-a deschis.
 */
import type { ZoneSnap } from '../core/snapshot';
import { STATUS_COLOR, STATUS_LABEL } from '../core/status';
import { h, Listeners } from './dom';
import { GROUP_LABEL, PIN_COLOR, SECTIONS, compareShops, norm, pinBadge, type SectionId, type ShopMeta } from './shop-pins';
import './shops.css';

let seq = 0;

/** pluralul românesc: 1 rezultat, 2–19 rezultate, 20+ „de rezultate” */
function plural(n: number, one: string, few: string) {
  if (n === 1) return `1 ${one}`;
  const r = n % 100;
  return n >= 20 && (r === 0 || r >= 20) ? `${n} de ${few}` : `${n} ${few}`;
}

export interface ShopsPanelCallbacks {
  onSelect(id: number): void;
  /** rândul de sub mouse / cu focalizare: evidențiază pinul pe hartă */
  onPreview(id: number | null): void;
  onOpenChange(open: boolean): void;
  onPins(on: boolean): void;
}

interface Row { meta: ShopMeta; li: HTMLElement; btn: HTMLButtonElement; zone: string }

export class ShopsPanel {
  readonly root: HTMLElement;
  readonly id = `fv-shops-${++seq}`;
  isOpen = false;
  private ls = new Listeners();
  private input: HTMLInputElement;
  private list: HTMLElement;
  private empty: HTMLElement;
  private status: HTMLElement;
  private rows = new Map<number, Row>();
  private secs: { id: SectionId; el: HTMLElement; count: HTMLElement; items: number[] }[] = [];
  private chips = new Map<SectionId | 'all', HTMLButtonElement>();
  private filter: SectionId | 'all' = 'all';
  private selected: number | null = null;
  private pinsSw: HTMLElement;
  private pinsOn = true;
  private returnFocus: HTMLElement | null = null;
  private statusTimer = 0;

  constructor(metas: ShopMeta[], zoneShort: (zoneId: string) => string, private cb: ShopsPanelCallbacks) {
    const tid = `${this.id}-t`, lid = `${this.id}-l`;
    const hasCodes = metas.some((m) => m.code);
    this.input = h('input', {
      class: 'fv-shops-input', type: 'search', placeholder: 'Caută după nume, cod sau zonă', 'aria-label': 'Caută un magazin sau un loc',
      'aria-controls': lid, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
    });
    const searchIcon = h('span', { class: 'fv-shops-search-i', 'aria-hidden': 'true' });
    searchIcon.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';

    // filtrele pe grupe (scurtături către secțiuni)
    const chipBar = h('div', { class: 'fv-shops-chips', role: 'group', 'aria-label': 'Filtrează după grupă' });
    const addChip = (id: SectionId | 'all', text: string, color?: string) => {
      const b = h('button', { type: 'button', class: 'fv-shops-chip', 'aria-pressed': String(id === 'all'), onClick: () => this.setFilter(id) },
        color ? h('i', { style: `background:${color}`, 'aria-hidden': 'true' }) : null, text);
      chipBar.append(b); this.chips.set(id, b);
    };
    addChip('all', 'Toate');

    // secțiunile, în ordinea legendei
    this.list = h('div', { class: 'fv-shops-list', id: lid, role: 'region', 'aria-label': 'Rezultate' });
    for (const s of SECTIONS) {
      const items = metas.filter((m) => m.section === s.id).sort(compareShops);
      if (!items.length) continue;
      addChip(s.id, s.chip, PIN_COLOR[s.pin]);
      const hid = `${this.id}-${s.id}`;
      const count = h('span', { class: 'fv-shops-h-n' }, String(items.length));
      const ul = h('ul', { class: 'fv-shops-ul', role: 'list' });
      for (const m of items) {
        const zone = zoneShort(m.venue.zoneId);
        const btn = h('button', {
          type: 'button', class: 'fv-shop-row', 'data-id': m.id,
          'aria-label': `${m.name}${m.code ? `, cod ${m.code}` : ''}, ${GROUP_LABEL[m.group]}${zone ? `, zona ${zone}` : ''}`,
        }, pinBadge(m), h('span', { class: 'fv-shop-row-n' }, m.name), h('span', { class: 'fv-shop-row-z' }, zone));
        const li = h('li', {}, btn);
        ul.append(li);
        this.rows.set(m.id, { meta: m, li, btn, zone: norm(zone) });
      }
      const el = h('section', { class: 'fv-shops-sec', 'aria-labelledby': hid },
        h('h3', { class: 'fv-shops-h', id: hid }, h('i', { style: `background:${PIN_COLOR[s.pin]}`, 'aria-hidden': 'true' }), s.title, count), ul);
      this.list.append(el);
      this.secs.push({ id: s.id, el, count, items: items.map((m) => m.id) });
    }
    this.empty = h('p', { class: 'fv-shops-empty', hidden: true });
    this.list.append(this.empty);
    this.status = h('p', { class: 'fv-sr', role: 'status', 'aria-live': 'polite' });

    this.pinsSw = h('div', { class: 'fv-shops-switch', role: 'switch', tabindex: 0, 'aria-checked': 'true' },
      h('span', {}, 'Pini pe hartă'), h('span', { class: 'fv-shops-sw', 'aria-hidden': 'true' }));
    const flipPins = () => { this.pinsOn = !this.pinsOn; this.pinsSw.setAttribute('aria-checked', String(this.pinsOn)); cb.onPins(this.pinsOn); };
    this.ls.on(this.pinsSw, 'click', flipPins);
    this.ls.on(this.pinsSw, 'keydown', ((e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flipPins(); } }) as EventListener);

    this.root = h('section', { class: 'fv-shops fv-glass', id: this.id, role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': tid, 'aria-hidden': 'true' },
      h('header', { class: 'fv-shops-head' },
        h('div', { class: 'fv-eyebrow' }, 'Harta oficială NIBIRU 2026'),
        h('h2', { id: tid }, 'Magazine'),
        h('p', { class: 'fv-shops-sub' }, `${plural(metas.length, 'loc', 'locuri')} · Food Corner, Fashion Street, parteneri, locații`),
        h('button', { class: 'fv-close', type: 'button', 'aria-label': 'Închide lista de magazine', title: 'Închide (Esc)', onClick: () => this.close() }, '✕')),
      h('div', { class: 'fv-shops-search' }, searchIcon, this.input),
      chipBar,
      this.list,
      h('footer', { class: 'fv-shops-foot' }, this.pinsSw,
        h('p', { class: 'fv-note' }, hasCodes ? 'Codurile și culorile pinilor urmează legenda hărții oficiale.' : 'Codurile oficiale nu sunt încă în date: pinii arată grupa (mov sau magenta).')),
      this.status);
    this.root.inert = true;

    this.ls.on(this.input, 'input', () => this.apply());
    this.ls.on(this.list, 'click', ((e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.fv-shop-row');
      if (b) cb.onSelect(Number(b.dataset.id));
    }) as EventListener);
    // previzualizare: rândul de sub mouse sau cu focalizare evidențiază pinul
    this.ls.on(this.list, 'pointerover', ((e: PointerEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.fv-shop-row');
      if (b && e.pointerType === 'mouse') cb.onPreview(Number(b.dataset.id));
    }) as EventListener);
    this.ls.on(this.list, 'pointerleave', () => cb.onPreview(null));
    this.ls.on(this.list, 'focusin', ((e: FocusEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.fv-shop-row');
      if (b) cb.onPreview(Number(b.dataset.id));
    }) as EventListener);
    this.ls.on(this.list, 'focusout', ((e: FocusEvent) => { if (!(e.relatedTarget as HTMLElement | null)?.closest?.('.fv-shop-row')) cb.onPreview(null); }) as EventListener);
    this.ls.on(this.root, 'keydown', ((e: KeyboardEvent) => this.onKey(e)) as EventListener);
  }

  // ---------------------------------------------------------------- deschidere / închidere

  open(returnFocus?: HTMLElement | null) {
    if (this.isOpen) { this.input.focus({ preventScroll: true }); return; }
    this.isOpen = true;
    this.returnFocus = returnFocus ?? null;
    this.root.inert = false;
    this.root.classList.add('fv-open');
    this.root.setAttribute('aria-hidden', 'false');
    this.input.focus({ preventScroll: true });
    if (this.selected !== null) this.reveal(this.selected);
    this.cb.onOpenChange(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    const hadFocus = this.root.contains(document.activeElement);
    this.root.classList.remove('fv-open');
    this.root.setAttribute('aria-hidden', 'true');
    this.root.inert = true;
    this.cb.onPreview(null);
    if (hadFocus) this.returnFocus?.focus({ preventScroll: true });
    this.cb.onOpenChange(false);
  }

  toggle(returnFocus?: HTMLElement | null) { if (this.isOpen) this.close(); else this.open(returnFocus); }

  /** rândul magazinului selectat (de pe hartă sau din listă) */
  setSelected(id: number | null) {
    if (id === this.selected) return;
    const prev = this.selected !== null ? this.rows.get(this.selected) : undefined;
    if (prev) { prev.btn.classList.remove('fv-sel'); prev.btn.removeAttribute('aria-current'); }
    this.selected = id;
    const r = id !== null ? this.rows.get(id) : undefined;
    if (r) { r.btn.classList.add('fv-sel'); r.btn.setAttribute('aria-current', 'true'); if (this.isOpen) this.reveal(id!); }
  }

  /** comutatorul „Pini pe hartă” (sincronizat din afară) */
  setPins(on: boolean) { this.pinsOn = on; this.pinsSw.setAttribute('aria-checked', String(on)); }

  // ---------------------------------------------------------------- filtrare

  private setFilter(id: SectionId | 'all') {
    this.filter = id;
    for (const [k, b] of this.chips) b.setAttribute('aria-pressed', String(k === id));
    this.list.scrollTop = 0;
    this.apply();
  }

  private matches(r: Row, toks: string[]) {
    return toks.every((t) => {
      // un singur caracter sau un număr scurt = cod (12, B); se acceptă și începutul unui cuvânt din nume
      if (/^([a-z]|\d{1,2})$/.test(t)) return r.meta.code?.toLowerCase() === t || norm(r.meta.name).split(/[^a-z0-9]+/).some((w) => w.startsWith(t));
      return r.meta.search.includes(t) || r.zone.includes(t);
    });
  }

  private apply() {
    const raw = this.input.value.trim();
    const toks = norm(raw).split(/\s+/).filter(Boolean);
    let total = 0;
    for (const s of this.secs) {
      const on = this.filter === 'all' || this.filter === s.id;
      let n = 0;
      for (const id of s.items) {
        const r = this.rows.get(id)!;
        const ok = on && (!toks.length || this.matches(r, toks));
        r.li.hidden = !ok;
        if (ok) n++;
      }
      s.el.hidden = n === 0;
      s.count.textContent = String(n);
      total += n;
    }
    this.empty.hidden = total > 0;
    if (!total) this.empty.textContent = raw ? `Niciun rezultat pentru „${raw}”.` : 'Niciun loc în această grupă.';
    // anunțul pentru cititoarele de ecran, după o scurtă pauză (nu la fiecare literă)
    clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => { this.status.textContent = plural(total, 'rezultat', 'rezultate'); }, 450);
  }

  // ---------------------------------------------------------------- tastatură

  private visibleRows(): HTMLButtonElement[] {
    const out: HTMLButtonElement[] = [];
    for (const s of this.secs) if (!s.el.hidden) for (const id of s.items) { const r = this.rows.get(id)!; if (!r.li.hidden) out.push(r.btn); }
    return out;
  }

  private focusRow(b: HTMLButtonElement | undefined) {
    if (!b) return;
    b.focus({ preventScroll: true });
    this.scrollIntoList(b);
  }

  private scrollIntoList(el: HTMLElement) {
    const lr = this.list.getBoundingClientRect(), r = el.getBoundingClientRect();
    const head = 34; // titlul lipicios al secțiunii
    if (r.top < lr.top + head) this.list.scrollTop += r.top - lr.top - head;
    else if (r.bottom > lr.bottom - 4) this.list.scrollTop += r.bottom - lr.bottom + 8;
  }

  private reveal(id: number) {
    const r = this.rows.get(id);
    if (r && !r.li.hidden) this.scrollIntoList(r.btn);
  }

  private onKey(e: KeyboardEvent) {
    // tastele din panou nu ajung la scurtăturile globale (spațiu = redare, săgeți = timp…)
    e.stopPropagation();
    const t = e.target as HTMLElement;
    const inInput = t === this.input;
    const rows = this.visibleRows();
    const idx = rows.indexOf(t as HTMLButtonElement);
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        if (inInput && this.input.value) { this.input.value = ''; this.apply(); } else this.close();
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (inInput) this.focusRow(rows[0]); else if (idx >= 0) this.focusRow(rows[Math.min(rows.length - 1, idx + 1)]);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (idx > 0) this.focusRow(rows[idx - 1]); else if (idx === 0) this.input.focus({ preventScroll: true });
        break;
      case 'Home': if (idx >= 0) { e.preventDefault(); this.focusRow(rows[0]); } break;
      case 'End': if (idx >= 0) { e.preventDefault(); this.focusRow(rows[rows.length - 1]); } break;
      case 'Enter':
        if (inInput && rows[0]) { e.preventDefault(); this.cb.onSelect(Number(rows[0].dataset.id)); }
        break;
    }
  }

  dispose() { clearTimeout(this.statusTimer); this.ls.clear(); this.root.remove(); this.rows.clear(); }
}

// ------------------------------------------------------------------ fișa magazinului selectat

export interface CardBounds { w: number; h: number; top: number; bottom: number }

/**
 * Fișa mică a magazinului selectat: nume, grupă, cod oficial, zona și ocuparea ei acum (din replay).
 * Stă deasupra pinului și îl urmărește; dacă pinul nu e pe ecran (AR, pini ascunși), se așază sus, la centru.
 */
export class ShopCard {
  readonly root = h('div', { class: 'fv-shop-card fv-glass', role: 'region', 'aria-label': 'Magazinul selectat', 'aria-hidden': 'true' });
  private body = h('div', { class: 'fv-shop-card-body', 'aria-live': 'polite' });
  private occ = h('div', { class: 'fv-shop-card-occ' });
  private zoneBtn: HTMLButtonElement;
  private meta: ShopMeta | null = null;
  private w = 260; private h = 120;
  private occKey = '';
  private tf = ''; private caretKey = '';
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;

  constructor(private zoneName: (zoneId: string) => string, cb: { onClose(): void; onZone(zoneId: string): void }) {
    this.zoneBtn = h('button', { class: 'fv-btn fv-shop-card-zone', type: 'button', onClick: () => { if (this.meta) cb.onZone(this.meta.venue.zoneId); } }, 'Vezi zona');
    this.root.append(
      h('button', { class: 'fv-close fv-shop-card-x', type: 'button', 'aria-label': 'Închide fișa magazinului', title: 'Închide (Esc)', onClick: () => cb.onClose() }, '✕'),
      this.body,
      h('div', { class: 'fv-shop-card-act' }, this.zoneBtn),
      h('i', { class: 'fv-shop-card-caret', 'aria-hidden': 'true' }));
    this.root.inert = true;
  }

  get visible() { return !!this.meta; }

  show(meta: ShopMeta | null) {
    this.meta = meta; this.occKey = ''; this.box = null;
    if (!meta) {
      this.root.classList.remove('fv-open'); this.root.setAttribute('aria-hidden', 'true'); this.root.inert = true;
      return;
    }
    const off = meta.venue.officialName && norm(meta.venue.officialName) !== norm(meta.name) ? meta.venue.officialName : '';
    this.body.replaceChildren(
      h('div', { class: 'fv-shop-card-top' },
        pinBadge(meta, 'fv-lg'),
        h('div', { class: 'fv-shop-card-t' },
          h('div', { class: 'fv-eyebrow' }, GROUP_LABEL[meta.group], meta.code ? h('b', {}, ` · cod ${meta.code}`) : null),
          h('h3', {}, meta.name),
          off ? h('div', { class: 'fv-shop-card-off' }, off) : null)),
      this.occ);
    this.zoneBtn.setAttribute('aria-label', `Vezi zona ${this.zoneName(meta.venue.zoneId)}`);
    this.root.style.setProperty('--c', meta.color);
    this.root.classList.add('fv-open'); this.root.setAttribute('aria-hidden', 'false'); this.root.inert = false;
    // repornește animația de intrare
    this.body.classList.remove('fv-pop'); void this.body.offsetWidth; this.body.classList.add('fv-pop');
  }

  /** dreptunghiul ocupat pe ecran (pentru ca numele magazinelor să-l ocolească) */
  rect() { return this.meta ? this.box : null; }

  update(anchor: { x: number; y: number; px: number } | null, snap: ZoneSnap | undefined, b: CardBounds) {
    if (!this.meta) return;
    const key = snap ? `${Math.round(snap.pct)}|${snap.level}` : '-';
    if (key !== this.occKey) {
      this.occKey = key;
      const zn = this.zoneName(this.meta.venue.zoneId);
      const parts: Node[] = [h('span', { class: 'fv-shop-card-zl' }, 'Zona ', h('b', {}, zn || '—'))];
      if (snap) parts.push(h('span', { class: 'fv-shop-card-st', title: 'Ocuparea zonei la pasul curent (replay)' },
        h('i', { style: `background:${STATUS_COLOR[snap.level]}`, 'aria-hidden': 'true' }),
        h('b', { class: 'fv-num' }, `${Math.round(snap.pct)}%`), ` ${STATUS_LABEL[snap.level]}`));
      this.occ.replaceChildren(...parts);
      this.w = this.root.offsetWidth || this.w; this.h = this.root.offsetHeight || this.h;
    }
    const W = this.w, H = this.h, M = 8;
    let x: number, y: number, caret = false, below = false, cx = W / 2;
    if (anchor && anchor.x > -10 && anchor.x < b.w + 10 && anchor.y > b.top - 10 && anchor.y < b.bottom + 10) {
      const r = anchor.px / 2;
      x = anchor.x - W / 2; y = anchor.y - r - 14 - H; caret = true;
      if (y < b.top) { y = anchor.y + r + 14; below = true; }
      if (y + H > b.bottom) { y = Math.max(b.top, b.bottom - H); caret = false; }
      x = Math.min(Math.max(M, x), Math.max(M, b.w - W - M));
      cx = Math.min(Math.max(18, anchor.x - x), W - 18);
    } else {
      x = (b.w - W) / 2; y = b.top + 6;
    }
    x = Math.round(x); y = Math.round(y);
    this.box = { x0: x, y0: y, x1: x + W, y1: y + H };
    const tf = `translate3d(${x}px, ${y}px, 0)`;
    if (tf !== this.tf) { this.tf = tf; this.root.style.transform = tf; }
    const ck = `${below}|${caret}|${Math.round(cx)}`;
    if (ck !== this.caretKey) {
      this.caretKey = ck;
      this.root.classList.toggle('fv-below', below);
      this.root.classList.toggle('fv-nocaret', !caret);
      this.root.style.setProperty('--caret-x', `${Math.round(cx)}px`);
    }
  }

  dispose() { this.root.remove(); this.meta = null; }
}
