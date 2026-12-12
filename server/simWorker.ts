// Firul separat al simulării pe zile (04 §5): primește setările, rulează rularea completă (08e §1) și trimite
// „prima rulare”, apoi „gata”.
import { parentPort, workerData } from 'node:worker_threads';
import { runAll, type SimConfig } from './daysim';

const run = await runAll(workerData as SimConfig, (first) => parentPort!.postMessage({ type: 'first', run: first }));
parentPort!.postMessage({ type: 'done', run });
