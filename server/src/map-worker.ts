import { parentPort, workerData } from 'node:worker_threads';
import { mapCode } from './map/index.ts';

parentPort!.postMessage(mapCode(workerData));
