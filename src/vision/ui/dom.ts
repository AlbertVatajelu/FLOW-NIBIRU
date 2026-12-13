/** Ajutor minimal pentru DOM (fără framework). Toate clasele au prefixul `fv-` (stiluri izolate). */
type Attrs = Record<string, string | number | boolean | undefined | ((e: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Ascultători înregistrați, eliberați toți la `destroy()`. */
export class Listeners {
  private list: (() => void)[] = [];
  on<T extends EventTarget>(t: T, type: string, fn: EventListenerOrEventListenerObject, opts?: AddEventListenerOptions | boolean) {
    t.addEventListener(type, fn, opts);
    this.list.push(() => t.removeEventListener(type, fn, opts));
  }
  add(off: () => void) { this.list.push(off); }
  clear() { for (const f of this.list.splice(0)) f(); }
  get size() { return this.list.length; }
}
