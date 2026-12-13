/**
 * Butonul QR din bara de sus: un cod pe care îl scanezi cu telefonul ca să deschizi ACELAȘI moment al simulării
 * (ora, varianta, sămânța, zona, straturile) direct în AR (sau în 3D). Codul se actualizează când se schimbă starea.
 * Generatorul QR (qrcode-generator, MIT) se încarcă doar la prima deschidere.
 */
import type { Store, StateKey } from '../core/state';
import { buildShareUrl, isLocalHost, shareParams, type ShareUrl } from '../core/share-link';
import { stepClock } from '../core/timeline';
import { h, Listeners } from './dom';
import type { SyncLeader } from '../integration/live-sync';

type Target = 'ar' | '3d';
const WATCH: StateKey[] = ['seed', 'step', 'variant', 'selectedZone', 'layers'];

/** QR ca SVG (module negre pe alb, cu zona de liniște de 3 module), pentru o adresă */
export async function qrSvg(text: string, margin = 3): Promise<{ svg: string; modules: number }> {
  const { default: qrcode } = await import('qrcode-generator');
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c)) continue;
      let w = 1; while (c + w < n && q.isDark(r, c + w)) w++; // rânduri unite: cale mai scurtă
      d += `M${c + margin} ${r + margin}h${w}v1h-${w}z`;
      c += w - 1;
    }
  }
  const s = n + margin * 2;
  return { modules: n, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img" aria-label="Cod QR"><rect width="${s}" height="${s}" fill="#ffffff"/><path d="${d}" fill="#14101c"/></svg>` };
}

interface PhoneInfo { origin: string | null; running: boolean | null; candidates: string[] }

/** pe localhost, serverul de dezvoltare spune adresa din rețea a serverului pentru telefon (vite.config.ts) */
async function fetchPhoneInfo(): Promise<PhoneInfo | null> {
  try {
    const r = await fetch('./__fv/phone', { cache: 'no-store' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    return (await r.json()) as PhoneInfo;
  } catch { return null; }
}

export class ShareQR {
  readonly button: HTMLButtonElement;
  readonly root: HTMLElement;
  private ls = new Listeners();
  private target: Target = 'ar';
  private targetBtns = new Map<Target, HTMLButtonElement>();
  private codeEl: HTMLElement;
  private momentEl: HTMLElement;
  private urlEl: HTMLElement;
  private noteEl: HTMLElement;
  private liveEl: HTMLElement;
  private copyBtn: HTMLButtonElement;
  private phone: PhoneInfo | null = null;
  private phoneAsked = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  private unsub: () => void;
  /** ultima adresă afișată (pentru teste și pentru „Copiază”) */
  url: string | null = null;

  // FLOW: `share` = pagina deschisă din QR (/vision) și parametrii ei în plus (ziua / live)
  constructor(private store: Store, private opts: { zoneName: (id: string) => string; onOpenChange?: (open: boolean) => void; leader?: SyncLeader; share?: { path: string; extra: Record<string, string> } }) {
    this.button = h('button', { class: 'fv-iconbtn fv-qr-btn', type: 'button', title: 'Deschide pe telefon (cod QR)', 'aria-label': 'Deschide pe telefon: cod QR', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onClick: () => this.toggle() }) as HTMLButtonElement;
    this.button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5v2M18.5 14h2" stroke-linecap="round"/></svg>';
    const seg = h('div', { class: 'fv-seg', role: 'group', 'aria-label': 'Ce deschide telefonul' });
    for (const [t, label] of [['ar', 'AR pe masă'], ['3d', '3D']] as [Target, string][]) {
      const b = h('button', { type: 'button', 'aria-pressed': String(t === this.target), onClick: () => { this.target = t; this.syncTarget(); this.render(); } }, label) as HTMLButtonElement;
      seg.append(b); this.targetBtns.set(t, b);
    }
    // codul mare, ușor de scanat de la distanță (nu se micșorează odată cu restul interfeței)
    this.codeEl = h('div', { class: 'fv-qr-code', 'aria-live': 'polite', style: 'width: min(288px, 74vw)' }, h('span', { class: 'fv-qr-wait' }, 'Se generează…'));
    this.momentEl = h('div', { class: 'fv-qr-moment' });
    this.urlEl = h('div', { class: 'fv-qr-url' });
    this.noteEl = h('p', { class: 'fv-note fv-qr-note' });
    this.liveEl = h('div', { class: 'fv-qr-live', 'aria-live': 'polite', hidden: '' });
    if (opts.leader) { const prev = opts.leader.onStatus; opts.leader.onStatus = (st) => { prev?.(st); this.renderLive(); }; }
    this.copyBtn = h('button', { class: 'fv-btn', type: 'button', onClick: () => void this.copy() }, 'Copiază linkul') as HTMLButtonElement;
    this.root = h('div', { class: 'fv-qr fv-glass', role: 'dialog', 'aria-label': 'Deschide pe telefon' },
      h('div', { class: 'fv-qr-head' },
        h('div', {}, h('div', { class: 'fv-eyebrow' }, 'Pe telefon'), h('h3', {}, 'Scanează cu telefonul')),
        h('button', { class: 'fv-qr-x', type: 'button', 'aria-label': 'Închide', onClick: () => this.close() }, '✕')),
      seg, this.codeEl, this.momentEl, this.liveEl, this.noteEl,
      h('div', { class: 'fv-row' }, this.copyBtn), this.urlEl);
    this.unsub = store.subscribe((c) => { if (this.isOpen && c.keys.some((k) => WATCH.includes(k))) this.schedule(); });
  }

  get isOpen() { return this.root.classList.contains('fv-open'); }

  toggle(open = !this.isOpen) {
    if (open === this.isOpen) return;
    this.root.classList.toggle('fv-open', open);
    this.button.setAttribute('aria-expanded', String(open));
    this.button.setAttribute('aria-pressed', String(open));
    this.opts.onOpenChange?.(open);
    if (open) void this.render();
  }
  open() { this.toggle(true); }
  close() { this.toggle(false); }

  private syncTarget() { for (const [t, b] of this.targetBtns) b.setAttribute('aria-pressed', String(t === this.target)); }

  /** în timpul redării pasul se schimbă des: codul se reface cel mult o dată pe secundă, ca să se poată scana */
  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; void this.render(); }, 1000);
  }

  private async link(): Promise<ShareUrl> {
    const st = this.store.state;
    const params = shareParams(st, this.target);
    if (isLocalHost(location.hostname) && !this.phoneAsked) { this.phoneAsked = true; this.phone = await fetchPhoneInfo(); }
    // în rețeaua locală telefonul urmărește live acest calculator (start / stop, ora); pe pagina publicată nu există releu
    if (this.opts.leader && isLocalHost(location.hostname) && this.phone?.origin) params.set('follow', '1');
    const sh = this.opts.share; // FLOW
    if (!sh) return buildShareUrl(location, params, this.phone?.origin);
    for (const [k, v] of Object.entries(sh.extra)) params.set(k, v);
    return buildShareUrl({ origin: location.origin, hostname: location.hostname, pathname: sh.path }, params, this.phone?.origin);
  }

  /** starea legăturii live (doar pe acest calculator, cu serverul pentru telefon) */
  private renderLive() {
    const L = this.opts.leader;
    if (!L || this.url === null || !this.url.includes('follow=1')) { this.liveEl.hidden = true; return; }
    const s = L.status;
    this.liveEl.hidden = false;
    this.liveEl.dataset.state = s.state;
    this.liveEl.textContent = s.state === 'live'
      ? (s.followers > 0 ? `● Live: ${s.followers === 1 ? 'un telefon urmărește' : `${s.followers} telefoane urmăresc`} acest calculator` : '◌ Live pornit: niciun telefon conectat încă')
      : s.state === 'no-relay' ? '✕ Live indisponibil: serverul pentru telefon (npm run dev:phone) nu răspunde' : '◌ Pornesc legătura live…';
  }

  async render() {
    const my = ++this.seq;
    const st = this.store.state;
    const c = stepClock(st.step);
    const zone = st.selectedZone ? ` · ${this.opts.zoneName(st.selectedZone)}` : '';
    this.momentEl.replaceChildren(
      h('b', {}, c.label), ` · varianta ${st.variant} (${st.variant === 'B' ? 'cu FLOW' : 'fără FLOW'}) · seed ${st.seed}${zone}`);
    const link = await this.link();
    if (my !== this.seq) return;
    this.url = link.url;
    this.copyBtn.disabled = !link.url;
    if (!link.url) {
      this.codeEl.replaceChildren(h('span', { class: 'fv-qr-wait' }, 'Fără cod'));
      this.urlEl.textContent = '';
      this.noteEl.textContent = 'Pagina e deschisă pe acest calculator (localhost), adresă pe care telefonul nu o poate deschide. Pornește `npm run dev:phone` și deschide pagina cu `npm run dev`, sau folosește versiunea publicată.';
      return;
    }
    const { svg } = await qrSvg(link.url);
    if (my !== this.seq) return;
    this.codeEl.innerHTML = svg;
    this.urlEl.textContent = link.url;
    const live = link.url.includes('follow=1');
    const what = live
      ? (this.target === 'ar'
        ? 'Telefonul urmărește live acest calculator: start, stop și ora de aici se văd și pe telefon. Live pe masă: Android (fără planșă) și planșa A4 (orice telefon). Pe iPhone, macheta fără planșă (Quick Look) nu poate urmări live. Deschide linkul în Safari sau Chrome, nu în cititorul de QR.'
        : 'Telefonul urmărește live acest calculator în 3D: start, stop și ora de aici; zoom și rotire pe telefon.')
      : this.target === 'ar'
        ? 'Telefonul deschide exact acest moment direct în AR: pe iPhone macheta pe masă, pe Android simularea live pe masă, iar planșa A4 merge pe orice telefon.'
        : 'Telefonul deschide exact acest moment, în 3D.';
    this.renderLive();
    let net = '';
    if (link.via === 'lan') {
      net = this.phone?.running === false
        ? ' Atenție: serverul pentru telefon nu răspunde: pornește `npm run dev:phone`.'
        : ' Telefonul trebuie să fie în aceeași rețea Wi-Fi; la prima deschidere acceptă avertismentul de certificat.';
    }
    this.noteEl.textContent = live ? `${what}${net}` : `${what} Codul se actualizează când schimbi ora sau varianta.${net}`;
  }

  private async copy() {
    if (!this.url) return;
    try { await navigator.clipboard.writeText(this.url); this.copyBtn.textContent = 'Copiat ✓'; }
    catch { this.copyBtn.textContent = 'Selectează linkul de mai jos'; }
    setTimeout(() => { this.copyBtn.textContent = 'Copiază linkul'; }, 1600);
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.unsub(); this.ls.clear(); this.button.remove(); this.root.remove();
  }
}
