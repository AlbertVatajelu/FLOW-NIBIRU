/** Emițător minimal de evenimente, local instanței (fără evenimente globale pe window). */
export type Listener<T> = (value: T) => void;

export class Emitter<E extends Record<string, unknown>> {
  private map = new Map<keyof E, Set<Listener<never>>>();
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as Listener<never>);
    return () => set!.delete(fn as Listener<never>);
  }
  emit<K extends keyof E>(type: K, value: E[K]): void {
    const set = this.map.get(type);
    if (!set) return;
    for (const fn of [...set]) (fn as Listener<E[K]>)(value);
  }
  clear(): void { this.map.clear(); }
  listenerCount(): number { let n = 0; for (const s of this.map.values()) n += s.size; return n; }
}
