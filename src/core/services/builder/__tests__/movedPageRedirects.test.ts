import { describe, expect, test } from 'vitest';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { generateRedirectFiles } from '../redirect.builder';
import { recordOldAddresses } from '@/core/services/seo/redirectRecords';
import { buildAddressMoves } from '@/core/services/addressMoves.service';
import { findNodeByPath, updatePathsRecursively } from '@/core/services/fileTree.service';
import type { SiteBundle } from '@/core/types';

describe('a moved page keeps its old address in the built site', () => {
  test('the old address becomes a redirect stub and a _redirects line', () => {
    const site = createSiteFixture('nestedPagesSite', { siteId: 'built-redirects' });
    const about = findNodeByPath(site.manifest.structure, 'content/about.md')!;

    // Move About under Home, the way the store does it, then record the old addresses.
    const movedAbout = updatePathsRecursively(about, 'content/home');
    const moves = buildAddressMoves(site, about, movedAbout);
    expect(moves.map((m) => [m.oldAddress, m.newAddress])).toEqual([['/about', '/home/about'], ['/about/team', '/home/about/team']]);

    const frontmatterByPath = Object.fromEntries(
      moves.map((m, i) => [m.path, site.contentFiles!.find((f) => f.path === (i === 0 ? 'content/about.md' : 'content/about/team.md'))!.frontmatter]),
    );
    const updates = recordOldAddresses({ moves, frontmatterByPath });

    // Apply the move to a copy of the site, as the store would.
    const home = site.manifest.structure[0];
    site.manifest.structure = [{ ...home, children: [movedAbout] }];
    site.contentFiles = site.contentFiles!.map((file) => {
      const move = moves.find((m) => (m.path === 'content/home/about.md' && file.path === 'content/about.md') || (m.path === 'content/home/about/team.md' && file.path === 'content/about/team.md'));
      if (!move) return file;
      const update = updates.find((u) => u.path === move.path)!;
      return { ...file, path: move.path, slug: move.path.replace(/^content\//, '').replace(/\.md$/, ''), frontmatter: { ...file.frontmatter, redirect_from: update.redirect_from } };
    });

    const bundle: SiteBundle = {};
    generateRedirectFiles(bundle, site);

    expect(Object.keys(bundle).sort()).toEqual(['_redirects', 'about/index.html', 'about/team/index.html']);
    expect(bundle['_redirects']).toContain('/about /home/about 301');
    expect(bundle['_redirects']).toContain('/about/team /home/about/team 301');
    expect(String(bundle['about/index.html'])).toContain('home/about');
  });
});
