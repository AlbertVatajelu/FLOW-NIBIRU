/** Foaia de jos a inspectorului pe telefon (Agent 7, stratul responsive): trage de mâner / antet
 *  în sus = extinde, în jos = strânge (iar din starea strânsă: închide, dacă e dat `onDismiss`);
 *  o atingere scurtă pe mâner sau pe antet comută. Folosește butonul existent „Detalii” (.fv-ins-more),
 *  deci starea rămâne a SelectionPanel (aria-expanded, textul butonului). Activ doar pe ecrane ≤ 760 px.
 *  Nu atinge canvasul: gesturile hărții (pinch, rotire) rămân la OrbitControls. */
export function attachSheetDrag(panel: HTMLElement, opts: { onDismiss?: () => void } = {}): () => void {
  const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 760px)') : null;
  let y0 = Number.NaN;
  let pid = -1;
  let onHandle = false;
  const expanded = () => panel.classList.contains('fv-expanded');
  const toggle = () => panel.querySelector<HTMLButtonElement>('.fv-ins-more')?.click();
  const isHandle = (t: EventTarget | null) =>
    t instanceof Element && !!t.closest('.fv-ins-grip, .fv-ins-head') && !t.closest('button, a, input, select, summary');

  const down = (e: PointerEvent) => {
    if (!mq?.matches || !e.isPrimary || !isHandle(e.target)) return;
    y0 = e.clientY; pid = e.pointerId; onHandle = true;
  };
  const up = (e: PointerEvent) => {
    if (!onHandle || e.pointerId !== pid) return;
    const dy = e.clientY - y0;
    onHandle = false; pid = -1; y0 = Number.NaN;
    if (Math.abs(dy) < 8) { toggle(); return; }
    if (dy < -24) { if (!expanded()) toggle(); return; }
    if (dy > 24) { if (expanded()) toggle(); else opts.onDismiss?.(); }
  };
  const cancel = (e: PointerEvent) => { if (e.pointerId === pid) { onHandle = false; pid = -1; } };

  panel.addEventListener('pointerdown', down);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  return () => {
    panel.removeEventListener('pointerdown', down);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
  };
}
