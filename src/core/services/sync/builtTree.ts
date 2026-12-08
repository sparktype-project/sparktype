/**
 * The built tree: the public site the builder produces, mapped to a service tree.
 *
 * Two questions are answered here:
 * - `publicSnapshotHash` is a cheap, deterministic hash of everything that can change the public
 *   site (the publication-filtered source tree plus the image entries). Draft-only edits do not
 *   change it, so the engine can avoid a build for them.
 * - `buildPublicTree` runs the existing builder (which already derives the public snapshot and
 *   drops drafts itself) and maps the resulting bundle to a snapshot, hashes and skipped files.
 *
 * The builder's output path layout is its own; this module only obeys the service's path and size
 * rules, reusing `normalizeTreePath` and `MAX_FILE_BYTES` from the source mapper.
 */
import type { LocalSiteData } from '@/core/types';
import { createPublicSiteSnapshot } from '@/core/services/builder/publication';
import { buildSiteBundle } from '@/core/services/siteBuilder.service';
import { sha256Hex } from './hash';
import { normalizeTreePath, siteToSourceTree, MAX_FILE_BYTES } from './treeMapper';
import type { SkippedFile } from './treeMapper';
import type { SourceSnapshot, TreeFiles, TreeIndex } from './types';

const encoder = new TextEncoder();

/** SHA-256 over the sorted `path:hash:size` lines of an index; identical indexes hash the same. */
export async function treeIndexHash(index: TreeIndex): Promise<string> {
  const lines = Object.keys(index)
    .sort()
    .map((path) => `${path}:${index[path].hash}:${index[path].size}`);

  return sha256Hex(encoder.encode(lines.join('\n')));
}

/**
 * Builds the public site and maps it to a tree.
 *
 * `buildSiteBundle` applies `createPublicSiteSnapshot` internally, so drafts are already gone and
 * must not be filtered here again. Files over the limit or with an invalid path are reported in
 * `skipped` and left out, exactly as the source mapper does.
 */
export async function buildPublicTree(site: LocalSiteData): Promise<{
  snapshot: SourceSnapshot;
  treeHash: string;
  skipped: SkippedFile[];
}> {
  const bundle = await buildSiteBundle(site);
  const files: TreeFiles = new Map();
  const index: TreeIndex = {};
  const skipped: SkippedFile[] = [];

  for (const [bundlePath, value] of Object.entries(bundle)) {
    const path = normalizeTreePath(bundlePath);

    if (!path) {
      skipped.push({ path: bundlePath, reason: 'invalid_path' });
      continue;
    }

    let data: Uint8Array;

    if (typeof value === 'string') {
      data = encoder.encode(value);
    } else {
      if (value.size > MAX_FILE_BYTES) {
        skipped.push({ path, reason: 'too_large', size: value.size });
        continue;
      }
      data = new Uint8Array(await value.arrayBuffer());
    }

    if (data.length > MAX_FILE_BYTES) {
      skipped.push({ path, reason: 'too_large', size: data.length });
      continue;
    }

    files.set(path, data);
    index[path] = { hash: await sha256Hex(data), size: data.length };
  }

  return { snapshot: { index, files }, treeHash: await treeIndexHash(index), skipped };
}

/**
 * A cheap deterministic hash of the public site.
 *
 * It combines the source tree of `createPublicSiteSnapshot(site)` (mapped with no image bytes, so
 * the mapping stays cheap) with the `images/` entries of `imageIndex`. Draft-only edits are
 * filtered out by the public snapshot and do not change the result.
 */
export async function publicSnapshotHash(
  site: LocalSiteData,
  imageIndex: TreeIndex,
): Promise<string> {
  const publicSite = createPublicSiteSnapshot(site);
  const { snapshot } = await siteToSourceTree(publicSite, {});
  const index: TreeIndex = { ...snapshot.index };

  for (const [path, entry] of Object.entries(imageIndex)) {
    if (!path.startsWith('images/')) continue;
    index[path] = entry;
  }

  return treeIndexHash(index);
}
