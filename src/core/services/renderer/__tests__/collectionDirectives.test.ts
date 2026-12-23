import Handlebars from 'handlebars';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { LocalSiteData } from '@/core/types';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { postProcessCollectionDirectives } from '../collectionDirectives';

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getLayoutManifest: vi.fn(async () => ({
    id: 'post',
    name: 'Post',
    layoutType: 'item',
    partials: [{ path: 'partials/card.hbs', name: 'Card', isDefault: true }],
  })),
}));

const directive = (layout: string) =>
  `<div data-collection-directive="true" data-collection="posts" data-layout="${layout}"></div>`;

describe('postProcessCollectionDirectives', () => {
  let site: LocalSiteData;

  beforeEach(() => {
    site = createSiteFixture('collectionSite');
    const itemLayout = site.manifest.collections![0].defaultItemLayout;
    Handlebars.registerPartial(
      `${itemLayout}/partials/card`,
      '<a href="{{url}}">{{frontmatter.title}} p{{@root.pageNumber}}</a>',
    );
  });

  afterEach(() => {
    Object.keys(Handlebars.partials).forEach((name) => Handlebars.unregisterPartial(name));
  });

  test('links to items relative to the exported page, so a site in a subfolder works', async () => {
    const html = await postProcessCollectionDirectives(
      directive('list-view'), site, { siteRootPath: '/', isExport: true }, site.contentFiles![0], 2,
    );

    expect(html).toMatch(/href="(\.\/|\.\.\/)[^"]*posts\/launch-day\/index\.html"/);
    expect(html).not.toContain('href="/');
    // The image helper reads the page number from the root context.
    expect(html).toContain('p2');
  });

  test('links from the site root in a preview', async () => {
    const html = await postProcessCollectionDirectives(
      directive('list-view'), site, { siteRootPath: '/', isExport: false }, site.contentFiles![0],
    );
    expect(html).toContain('href="/posts/launch-day"');
  });

  test('names the chosen layout on the container so a theme can style it', async () => {
    const render = (layout: string) => postProcessCollectionDirectives(
      directive(layout), site, { siteRootPath: '/', isExport: true }, site.contentFiles![0],
    );
    expect(await render('book-grid')).toContain('class="collection-grid collection-view--book-grid ');
    expect(await render('list-view')).toContain('class="collection-list collection-view--list-view ');
    expect(await render('x&quot; onclick')).toContain('class="collection-list collection-view--list ');
  });
});
