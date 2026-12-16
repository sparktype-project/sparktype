import type { LocalSiteData } from '@/core/types';
import { summariseTagGroups } from '../tagGroupData';

describe('summariseTagGroups', () => {
  const site = {
    manifest: {
      siteId: 's1',
      title: 'T',
      collections: [
        { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
        { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
      ],
      tagGroups: [
        { id: 'topics', name: 'Topics', applicableCollections: ['news', 'gone', 'events'] },
        { id: 'unused', name: 'Unused', applicableCollections: [] },
      ],
      tags: [
        { id: 't1', name: 'Process', groupId: 'topics' },
        { id: 't2', name: 'Tools', groupId: 'topics' },
        { id: 't3', name: 'Other', groupId: 'missing-group' },
      ],
    },
  } as unknown as LocalSiteData;

  test('counts each group tags and resolves its collection names, dropping missing ids', () => {
    expect(summariseTagGroups(site)).toEqual([
      { id: 'topics', name: 'Topics', tagCount: 2, usedBy: ['News', 'Events'] },
      { id: 'unused', name: 'Unused', tagCount: 0, usedBy: [] },
    ]);
  });

  test('a site with no tag groups has none to list', () => {
    expect(summariseTagGroups({ manifest: { siteId: 'x' } } as unknown as LocalSiteData)).toEqual([]);
  });
});
