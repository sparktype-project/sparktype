import { getPreviewPath } from '../previewPath';

describe('getPreviewPath', () => {
  test('previews the open page', () => {
    expect(getPreviewPath('a', '/sites/a/edit/content/about', 'home')).toBe('/sites/a/view/about');
  });

  test('previews the homepage without a path', () => {
    expect(getPreviewPath('a', '/sites/a/edit/content/about', 'about')).toBe('/sites/a/view');
  });

  test('falls back to the homepage preview away from content pages', () => {
    expect(getPreviewPath('a', '/sites/a/settings', null)).toBe('/sites/a/view');
    expect(getPreviewPath('a', '/sites/a/edit/content', 'home')).toBe('/sites/a/view');
  });
});
