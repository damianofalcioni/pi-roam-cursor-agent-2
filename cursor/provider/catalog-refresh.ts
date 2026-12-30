const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 60 * 1000;

export function createCatalogRefresh(now: () => number = Date.now) {
  const pending = new Map<string, Promise<void>>();
  const retryAfter = new Map<string, number>();
  const isStale = (lastRefresh: number) => lastRefresh <= 0 || now() - lastRefresh >= MAX_AGE_MS;
  return {
    isStale,
    run(key: string, lastRefresh: number, force: boolean, update: () => Promise<void>): Promise<void> {
      const existing = pending.get(key);
      if (existing) return existing;
      if (!force && (!isStale(lastRefresh) || now() < (retryAfter.get(key) ?? 0))) return Promise.resolve();

      const run = Promise.resolve().then(update).then(
        () => { retryAfter.delete(key); },
        (error) => {
          if (pending.get(key) === run) retryAfter.set(key, now() + RETRY_DELAY_MS);
          throw error;
        },
      ).finally(() => { if (pending.get(key) === run) pending.delete(key); });
      pending.set(key, run);
      return run;
    },
    forget(key: string): void {
      pending.delete(key);
      retryAfter.delete(key);
    },
  };
}
