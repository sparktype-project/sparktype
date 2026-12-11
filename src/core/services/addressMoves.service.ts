import type { LocalSiteData, StructureNode } from '@/core/types';
import type { AddressMove } from '@/core/services/seo/redirectRecords';
import { getMovedAddress, getPageAddress } from '@/core/services/pageAddress.service';

/**
 * Pairs a page and the pages under it (before) with the same pages after a move or rename, and
 * says what each one's address was and is. `site` must be the site as it was before the change,
 * because addresses are read from the pages' old paths.
 */
export function buildAddressMoves(
  site: Pick<LocalSiteData, 'manifest' | 'contentFiles'>,
  oldNode: StructureNode,
  newNode: StructureNode,
): AddressMove[] {
  const moves: AddressMove[] = [{
    path: newNode.path,
    oldAddress: getPageAddress(oldNode, site),
    newAddress: getMovedAddress(oldNode, newNode, site),
  }];
  (oldNode.children ?? []).forEach((child, index) => {
    const moved = newNode.children?.[index];
    if (moved) moves.push(...buildAddressMoves(site, child, moved));
  });
  return moves;
}
