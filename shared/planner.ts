// 08 (F213C): rata de acceptare estimată pentru planul alertei (R-205 F205D), copiată neschimbată din pachetul
// laboratorului (integration/flow-logic-v1/src/redirect-fixes.ts = engine/experimental/adaptive-planner.ts).
// p̂ ~ Beta(α0 + acceptați, β0 + ignorați), α0 = 10 · 0,25, β0 = 10 · 0,75; planul folosește cuantila 0,5.
// Valorile 0,25, 10 și 0,5 sunt presupuneri (nivel D în R-205). Acceptarea reală a oamenilor rămâne followRate.
/** ln Γ (Lanczos, g = 7) */
export function lnGamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1; let a = c[0]; const t = x + 7.5; for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a: number, b: number, x: number) {
  const EPS = 3e-14, FP = 1e-300; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap; if (Math.abs(d) < FP) d = FP; d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) { const m2 = 2 * m; let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2)); d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2)); d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < EPS) break; }
  return h;
}
/** funcția beta incompletă regularizată I_x(a, b) */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
/** cuantila q a Beta(a, b), prin bisecție (precizie 1e-10) */
export function betaQuantile(q: number, a: number, b: number): number {
  if (!(a > 0 && b > 0) || q <= 0 || q >= 1) throw new Error('parametri Beta invalizi');
  let lo = 0, hi = 1; for (let k = 0; k < 100; k++) { const m = (lo + hi) / 2; if (betaCdf(m, a, b) < q) lo = m; else hi = m; } return (lo + hi) / 2;
}
/** valorile din R-205 (research/inbox, parameters): accept_base_probability 0,25, planner_prior_strength 10, planner_posterior_quantile 0,5; toate nivel D în R-205 */
export const R205_PLANNER = { p0: 0.25, strength: 10, q: 0.5 } as const;
export interface PlannerState { alpha: number; beta: number; accepted: number; declined: number }
/** priorul: α0 = tărie·p0, β0 = tărie·(1 − p0) (parametrii digital.planner_prior_strength și digital.accept_base_probability) */
export const initPlanner = (p0: number, strength: number): PlannerState => ({ alpha: strength * p0, beta: strength * (1 - p0), accepted: 0, declined: 0 });
/** actualizarea DOAR din răspunsuri observabile în aplicație (fără p_true) */
export const observeResponses = (st: PlannerState, accepted: number, declined: number): PlannerState => {
  if (accepted < 0 || declined < 0 || !Number.isInteger(accepted) || !Number.isInteger(declined)) throw new Error('numărări invalide');
  return { alpha: st.alpha + accepted, beta: st.beta + declined, accepted: st.accepted + accepted, declined: st.declined + declined };
};
export const plannerRate = (st: PlannerState, q: number) => betaQuantile(q, st.alpha, st.beta);
