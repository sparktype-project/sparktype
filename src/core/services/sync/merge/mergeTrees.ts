import type { MergeConflict, TreeEntry, TreeIndex } from '@/core/services/sync/types';

function hasOwn(index: TreeIndex, path: string): boolean {
  return Object.prototype.hasOwnProperty.call(index, path);
}

function entryAt(index: TreeIndex, path: string): TreeEntry | undefined {
  return hasOwn(index, path) ? index[path] : undefined;
}

function sameEntry(a: TreeEntry | undefined, b: TreeEntry | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.hash === b.hash && a.size === b.size;
}

/** Assign without invoking a `__proto__` setter for a path that happens to be named like one. */
function setEntry(index: TreeIndex, path: string, entry: TreeEntry): void {
  Object.defineProperty(index, path, {
    value: entry,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * Three-way merge of tree manifests (path to hash and size).
 *
 * - Changed on one side only wins.
 * - The same change on both sides is no conflict.
 * - Deleted on one side and unchanged on the other deletes.
 * - Deleted on one side and changed on the other is a `changed-vs-deleted` conflict.
 * - Changed differently on both sides is reported in `bothChanged` so the caller can try
 *   text or manifest merging; if that fails the caller records a `both-changed` conflict.
 *
 * Conflicting paths are absent from `merged`.
 */
export function mergeTreeIndexes(
  base: TreeIndex,
  local: TreeIndex,
  remote: TreeIndex,
): { merged: TreeIndex; conflicts: MergeConflict[]; bothChanged: string[] } {
  const merged: TreeIndex = {};
  const conflicts: MergeConflict[] = [];
  const bothChanged: string[] = [];
  const paths = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);

  for (const path of paths) {
    const baseEntry = entryAt(base, path);
    const localEntry = entryAt(local, path);
    const remoteEntry = entryAt(remote, path);

    const localChanged = !sameEntry(localEntry, baseEntry);
    const remoteChanged = !sameEntry(remoteEntry, baseEntry);

    if (!localChanged && !remoteChanged) {
      if (baseEntry !== undefined) setEntry(merged, path, baseEntry);
      continue;
    }

    if (localChanged && !remoteChanged) {
      if (localEntry !== undefined) setEntry(merged, path, localEntry);
      continue;
    }

    if (!localChanged && remoteChanged) {
      if (remoteEntry !== undefined) setEntry(merged, path, remoteEntry);
      continue;
    }

    // Both sides changed.
    if (sameEntry(localEntry, remoteEntry)) {
      if (localEntry !== undefined) setEntry(merged, path, localEntry);
      continue;
    }

    if (localEntry === undefined || remoteEntry === undefined) {
      conflicts.push({ path, kind: 'changed-vs-deleted' });
      continue;
    }

    bothChanged.push(path);
  }

  return { merged, conflicts, bothChanged };
}
