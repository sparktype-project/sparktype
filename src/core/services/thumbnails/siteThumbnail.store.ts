/**
 * Where a site's thumbnail is kept: one record per site in a local metadata store. Not part of
 * a site's export or backup; it can always be rebuilt from the site's content.
 */
import { readMetadata, removeMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';

const STORE = 'siteThumbnails';

export interface StoredThumbnail {
  /** The image, about 640 x 480, WebP (or PNG where WebP is not available). */
  blob: Blob;
  capturedAt: number;
  /** Hash of the site's content when this was captured; compared to decide if it is stale. */
  contentHash: string;
}

export function getThumbnail(siteId: string): Promise<StoredThumbnail | null> {
  return readMetadata<StoredThumbnail>(STORE, siteId);
}

export function putThumbnail(siteId: string, value: StoredThumbnail): Promise<void> {
  return writeMetadata(STORE, siteId, value);
}

export function deleteThumbnail(siteId: string): Promise<void> {
  return removeMetadata(STORE, siteId);
}
