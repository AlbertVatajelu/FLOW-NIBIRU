import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { ReplayDataProvider } from '../adapters/replay-adapter';
import type { GeoData } from '../core/types';
import { DEFAULT_CONFIG, runDay } from '../../../server/daysim';
import { runOf, toReplayBundle, truthOf } from '../../../shared/vision';
import { SCENARIOS } from '../../../shared/world';

// FLOW: rădăcina e proiectul FLOW; modulul stă în src/vision/, resursele în public/flow-vision/, datele hărții în scripts/data/
export const ROOT = resolve(import.meta.dirname, '../../..');
export const VISION = resolve(ROOT, 'src/vision');
export const readJson = <T = unknown>(rel: string): T => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8')) as T;
export const nodeSha256 = async (text: string) => createHash('sha256').update(text).digest('hex');
export const geo = () => readJson<GeoData>('public/flow-vision/data/geo.json');

// FLOW: replay-ul = ziua NIBIRU din motorul nostru (adevărul), fără FLOW (A) și cu FLOW (B), prin shared/vision.ts
export const SEED = DEFAULT_CONFIG.seed;
let days: ReturnType<typeof runDay>[] | null = null;
export const nibiru = () => (days ??= [false, true].map((flow) => runDay(SCENARIOS[0], { flow, deals: flow, jackpot: false }, DEFAULT_CONFIG)));
export const bundle = () => {
  const [a, b] = nibiru();
  const sc = SCENARIOS[0];
  return toReplayBundle({
    scenario: { id: sc.id, title: sc.title, date: sc.date },
    seed: SEED,
    people: b.people,
    notice: 'SIMULAT',
    runs: [runOf('A', truthOf(a), a), runOf('B', truthOf(b), b)],
  });
};
let cached: Promise<ReplayDataProvider> | null = null;
export const replay = () => (cached ??= bundle().then((x) => ReplayDataProvider.fromBundle(x, nodeSha256)));
