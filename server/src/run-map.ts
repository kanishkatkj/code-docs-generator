import { Worker } from 'node:worker_threads';
import type { Mapped } from './map-worker.ts';
import { UserError } from './user-error.ts';

/**
 * Hides keys and maps a project, in a separate thread. Code made to be slow or to use too much memory
 * then stops only its own request, and the server keeps answering others.
 */
export function runMap(files: Map<string, string>, signal: AbortSignal, seconds = 30): Promise<Mapped> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./map-worker.ts', import.meta.url), { workerData: files, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const stop = (err: unknown) => {
      done();
      reject(err);
      void worker.terminate();
    };
    const timer = setTimeout(() => stop(new UserError(422, 'This project took too long to read.')), seconds * 1000);
    const onAbort = () => stop(signal.reason);
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort);
    worker.once('message', (mapped: Mapped) => {
      done();
      resolve(mapped);
    });
    worker.once('error', (err) => {
      console.error('Mapping failed:', err);
      stop(new UserError(422, 'This project could not be read.'));
    });
    worker.once('exit', () => stop(new UserError(422, 'This project could not be read.')));
  });
}
