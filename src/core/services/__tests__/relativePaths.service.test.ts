import { getPageLink, getRelativePath } from '../relativePaths.service';

describe('relativePaths.service', () => {
  test('returns absolute external targets unchanged', () => {
    expect(
      getRelativePath(
        'blog/post/index.html',
        'https://res.cloudinary.com/dhcgic4ld/image/upload/c_fill,h_600,w_1200/f_auto/q_auto/Untitled_Artwork_3'
      )
    ).toBe(
      'https://res.cloudinary.com/dhcgic4ld/image/upload/c_fill,h_600,w_1200/f_auto/q_auto/Untitled_Artwork_3'
    );
  });

  test('returns protocol-relative and data URL targets unchanged', () => {
    expect(getRelativePath('blog/post/index.html', '//res.cloudinary.com/demo/image/upload/mk')).toBe(
      '//res.cloudinary.com/demo/image/upload/mk'
    );
    expect(getRelativePath('blog/post/index.html', 'data:image/png;base64,abc123')).toBe(
      'data:image/png;base64,abc123'
    );
  });

  test('still calculates relative paths for local targets', () => {
    expect(getRelativePath('blog/post/index.html', '_site/assets/derivatives/hero.jpg')).toBe(
      '../../_site/assets/derivatives/hero.jpg'
    );
  });
});

describe('getPageLink', () => {
  test.each([
    ['the homepage from itself', 'index.html', 'index.html', './'],
    ['a page from itself', 'about/index.html', 'about/index.html', './'],
    ['a page from the homepage', 'index.html', 'about/index.html', './about/'],
    ['the homepage from a nested page', 'about/team/index.html', 'index.html', '../../'],
    ['a parent page', 'about/team/index.html', 'about/index.html', '../'],
    ['page 1 from page 2 of the homepage', 'page/2/index.html', 'index.html', '../../'],
    ['a page whose address ends like the file name', 'index.html', 'my-index.html', './my-index.html'],
  ])('links to %s by folder', (_name, from, to, expected) => {
    expect(getPageLink(from, to)).toBe(expected);
  });
});
