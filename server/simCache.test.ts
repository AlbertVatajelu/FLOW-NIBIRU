import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type SimRun } from './daysim';
import { readSimCache, simKey, writeSimCache } from './simCache';

describe('cache-ul simulării', () => {
  it('amprenta depinde de setări', () => {
    expect(simKey(DEFAULT_CONFIG)).toBe(simKey({ ...DEFAULT_CONFIG }));
    expect(simKey({ ...DEFAULT_CONFIG, runs: DEFAULT_CONFIG.runs + 1 })).not.toBe(simKey(DEFAULT_CONFIG));
  });

  it('citește doar rularea cu aceeași amprentă', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'flow-sim-')), 'sim.json');
    const run = { tookMs: 1 } as unknown as SimRun;
    expect(readSimCache('a', file)).toBeNull();
    writeSimCache('a', run, file);
    expect(readSimCache('a', file)).toEqual(run);
    expect(readSimCache('b', file)).toBeNull();
  });
});
