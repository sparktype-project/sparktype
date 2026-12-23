import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PageType } from '@/core/types';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { render } from '../render.service';
import { assertCustomThemeSafe } from '../customThemeCheck';

const { filesMock } = vi.hoisted(() => ({ filesMock: vi.fn() }));

vi.mock('@/core/services/assetStorage.service', async () => ({
  ...(await vi.importActual<object>('@/core/services/assetStorage.service')),
  getAllCustomThemeFiles: filesMock,
}));

const manifest = JSON.stringify({
  name: 'Mine',
  version: '1.0.0',
  files: [{ path: 'base.hbs', type: 'base' }],
});

function theme(extra: Record<string, string | Blob> = {}) {
  return { 'theme.json': manifest, 'base.hbs': '<main>{{{body}}}</main>', ...extra };
}

describe('assertCustomThemeSafe', () => {
  beforeEach(() => filesMock.mockReset());

  test('accepts a theme that an import would accept', async () => {
    filesMock.mockResolvedValue(theme({ 'style.css': 'body { color: red }' }));
    await expect(assertCustomThemeSafe('s1', 'mine')).resolves.toBeUndefined();
  });

  test.each([
    ['an inline script', { 'base.hbs': '<script>fetch("https://evil.example")</script>' }],
    ['a script from an untrusted domain', { 'partials/x.hbs': '<script src="https://evil.example/a.js"></script>' }],
    ['an inline event handler', { 'base.hbs': '<img src="x" onerror="steal()">' }],
    ['an untrusted stylesheet import', { 'style.css': '@import url("https://evil.example/a.css");' }],
    ['a blocked file type', { 'run.php': '<?php ?>' }],
  ])('refuses %s', async (_label, files) => {
    filesMock.mockResolvedValue(theme(files));
    await expect(assertCustomThemeSafe('s1', 'mine')).rejects.toThrow('Custom theme "mine" was not rendered');
  });

  test('reads templates stored as blobs', async () => {
    filesMock.mockResolvedValue(theme({ 'base.hbs': new Blob(['<script>1</script>']) }));
    await expect(assertCustomThemeSafe('s1', 'mine')).rejects.toThrow('Inline script');
  });

  test('leaves bundled themes to the build', async () => {
    await expect(assertCustomThemeSafe('s1', 'sparksite')).resolves.toBeUndefined();
    expect(filesMock).not.toHaveBeenCalled();
  });
});

describe('render', () => {
  test('refuses to render a page with an unsafe custom theme', async () => {
    filesMock.mockReset().mockResolvedValue(theme({ 'base.hbs': '<script>1</script>' }));
    const site = createSiteFixture('basicSite');
    site.manifest.theme.name = 'mine';
    await expect(
      render(
        site,
        { type: PageType.SinglePage, layoutPath: 'page', contentFile: site.contentFiles![0]!, pageTitle: 'Home' } as never,
        { siteRootPath: '/', isExport: false },
      ),
    ).rejects.toThrow('Custom theme "mine" was not rendered');
  });
});
