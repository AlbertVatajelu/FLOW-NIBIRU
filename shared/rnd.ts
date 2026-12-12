// Zarul determinist (06 §1): fără stare, depinde doar de sămânță, agent și cheie.
export function rnd(seed: number, agent: number, k: number): number {
  let h = (seed ^ Math.imul(agent + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
