// Cache-ul rulării de la pornire (abatere voită, etapa 2 a optimizării): dacă nici setările, nici codul
// simulării nu s-au schimbat, rularea se citește de pe disc în loc de ~95 s de calcul.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SimConfig, SimRun } from './daysim';

const FILE = path.resolve('.cache/sim.json');

// Amprenta: setările plus tot codul de care depinde simularea (shared/, fără teste, și server/daysim.ts).
export function simKey(cfg: SimConfig, root = process.cwd()): string {
  const shared = path.join(root, 'shared');
  const files = readdirSync(shared)
    .filter((f) => !f.endsWith('.test.ts'))
    .sort()
    .map((f) => path.join(shared, f));
  const h = createHash('sha1').update(JSON.stringify(cfg));
  for (const f of [...files, path.join(root, 'server', 'daysim.ts')]) h.update(f).update(readFileSync(f));
  return h.digest('hex');
}

export function readSimCache(key: string, file = FILE): SimRun | null {
  try {
    const c = JSON.parse(readFileSync(file, 'utf8')) as { key: string; run: SimRun };
    return c.key === key ? c.run : null;
  } catch {
    return null; // fără cache sau fișier stricat: se calculează
  }
}

export function writeSimCache(key: string, run: SimRun, file = FILE): void {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ key, run }));
  } catch (e) {
    console.log('[FLOW] Cache-ul simulării nu s-a putut scrie:', e);
  }
}
