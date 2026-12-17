import { forEachWithConcurrency } from '@/core/libraries/concurrency';

export const MAX_CONCURRENT_REQUESTS = 6;

/**
 * Runs `load` for every item, several at a time, and returns the results in the
 * order of `items`. After a failure no new item starts. Items start in order, so
 * the error thrown is always the one for the earliest failing item.
 */
export async function loadAll<T, R>(items: T[], load: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const failures: { index: number; error: unknown }[] = [];

  await forEachWithConcurrency([...items.entries()], MAX_CONCURRENT_REQUESTS, async ([index, item]) => {
    if (failures.length > 0) return;
    try {
      results[index] = await load(item);
    } catch (error) {
      failures.push({ index, error });
    }
  });

  if (failures.length > 0) {
    throw failures.reduce((first, next) => (next.index < first.index ? next : first)).error;
  }
  return results;
}

/** Encodes each segment once, so `#`, `?` and `%2e%2e` stay part of the file's name. */
export function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}
