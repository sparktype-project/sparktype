/**
 * Types shared by the services sync module.
 *
 * A tree maps every file path to the SHA-256 hex of its bytes and its size. Patterns:
 * - `TreeIndex` is the serialisable manifest the service stores.
 * - `TreeFiles` holds the bytes themselves, keyed by the same paths.
 */

export interface TreeEntry {
  hash: string;
  size: number;
}

export type TreeIndex = Record<string, TreeEntry>;

export type TreeFiles = Map<string, Uint8Array>;

export interface SourceSnapshot {
  index: TreeIndex;
  files: TreeFiles;
}

export type ConflictKind = 'both-changed' | 'changed-vs-deleted';

export interface MergeConflict {
  path: string;
  kind: ConflictKind;
}
