// Excesul peste 85% în zona alertei, în cei 6 pași (30 min) de după alertă: cu alerta și în aceeași zi fără acea alertă
// (EXP-215-R208, ramificare; festival, sămânța 2027, 100.000 de oameni). Date SINTETICE, copiate neschimbate din pachetul
// laboratorului: results/experiments/EXP-215-R208/per-alert.csv. Doar alertele cu ceva de mutat (plan.move > 0).
// B = FLOW actual; FINAL+F = configurația finală (01 + 07 + 08 + 09).
// Fiecare rând: [indexul alertei, zona, pasul, plan.move, notificați, urmează, exces cu alertă, exces fără alertă].
import type { DayResult, SimConfig } from '../../server/daysim';

export const ALERT_EXCESS_2027: Record<string, [number, number, number, number, number, number, number, number][]> = {
  "B": [
    [2,6,38,351,853,219,47323,48913],
    [3,10,42,1899,3613,924,7506,8641],
    [4,3,44,164,656,165,7355,8802],
    [5,4,47,37,148,31,3701,3681],
    [6,6,48,2009,927,227,63013,63018],
    [7,9,51,1004,3025,759,296,962],
    [8,10,52,101,404,123,11927,12952],
    [9,3,54,201,804,205,22842,24067],
    [11,4,57,629,2516,591,5906,8336],
    [12,6,58,2019,1651,417,62978,62983],
    [13,10,62,315,1260,305,4126,6566],
    [14,9,63,1134,3195,778,0,0],
    [15,3,64,754,1898,476,9563,14310],
    [16,11,65,1121,4484,1098,0,0],
    [18,6,68,1591,1905,449,37293,37593],
    [19,5,74,2122,4133,1033,31842,54177],
    [20,1,79,37,148,29,0,0],
    [21,5,84,5176,6090,1484,0,0],
    [22,6,87,3610,2349,602,763,5024],
  ],
  "FINAL+F": [
    [0,6,31,262,1126,315,13000,7848],
    [2,6,41,1857,474,124,54328,55108],
    [3,10,42,1346,3290,838,2031,2211],
    [5,4,50,23,89,21,1296,1391],
    [6,6,51,2187,162,45,62863,62858],
    [8,10,54,1020,3142,784,2886,3411],
    [10,3,60,895,1663,422,2903,5010],
    [11,6,61,2219,63,11,62873,62868],
    [13,10,64,83,325,85,0,0],
    [16,6,71,1496,426,117,5411,6411],
    [17,5,72,3562,5255,1339,28318,39907],
    [19,5,82,5115,6574,1614,21134,36124],
    [21,6,87,3081,1747,445,0,0],
  ],
};

// Rândurile se folosesc doar pentru ziua care are exact acele alerte (aceeași zi ca în laborator); altfel null.
// Rezultatul: indexul alertei → excesul cu și fără ea (persoane-minut).
export function alertExcess(
  d: Pick<DayResult, 'scenario' | 'flow' | 'alerts'>,
  cfg: Pick<SimConfig, 'seed' | 'people'>,
): Map<number, { with: number; without: number }> | null {
  if (d.scenario.id !== 'festival' || !d.flow || cfg.seed !== 2027 || cfg.people !== 100000) return null;
  const moving = d.alerts.filter((a) => a.plan.move > 0).length;
  for (const rows of Object.values(ALERT_EXCESS_2027)) {
    const same =
      rows.length === moving &&
      rows.every(([ix, area, step, move, notified, followers]) => {
        const a = d.alerts[ix];
        return a && a.areaIndex === area && a.step === step && a.plan.move === move && a.notified === notified && a.followers === followers;
      });
    if (same) return new Map(rows.map((r) => [r[0], { with: r[6], without: r[7] }]));
  }
  return null;
}
