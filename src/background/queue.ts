let tail: Promise<unknown> = Promise.resolve();

/**
 * Serialize every read-modify-write of chat storage in the worker, so a
 * streaming flush and a rename (for example) never overwrite each other.
 */
export function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.catch(() => undefined);
  return run;
}
