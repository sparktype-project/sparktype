import type { LocalSiteData } from '@/core/types';
import { getCollections } from '@/core/services/collections.service';
import { getTagGroups } from '@/core/services/tagGroups.service';
import { getTagsInGroup } from '@/core/services/tags.service';

export interface TagGroupSummary {
  id: string;
  name: string;
  tagCount: number;
  /** Collection names this group applies to; ids with no collection are dropped. */
  usedBy: string[];
}

/** One row per tag group for the Tags screen. */
export function summariseTagGroups(site: Pick<LocalSiteData, 'manifest'>): TagGroupSummary[] {
  const { manifest } = site;
  const collectionNames = new Map(getCollections(manifest).map((collection) => [collection.id, collection.name]));

  return getTagGroups(manifest).map((group) => ({
    id: group.id,
    name: group.name,
    tagCount: getTagsInGroup(manifest, group.id).length,
    usedBy: group.applicableCollections
      .map((id) => collectionNames.get(id))
      .filter((name): name is string => name !== undefined),
  }));
}
