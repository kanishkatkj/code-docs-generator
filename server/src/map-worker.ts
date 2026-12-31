import { parentPort, workerData } from 'node:worker_threads';
import { mapCode, type CodeMap } from './map/index.ts';
import { hideSecrets, type Hidden } from './secrets.ts';

export interface Mapped {
  /** The code with keys and passwords replaced by stars. Only this version may be saved. */
  files: Map<string, string>;
  hidden: Hidden[];
  map: CodeMap;
}

const { files, hidden } = hideSecrets(workerData);
parentPort!.postMessage({ files, hidden, map: mapCode(files) } satisfies Mapped);
