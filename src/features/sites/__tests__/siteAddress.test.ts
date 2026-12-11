import { describe, expect, test } from 'vitest';
import { CLOUD_DOMAIN, CLOUD_PRICE_LABEL, slugFromName } from '../siteAddress';

describe('slugFromName', () => {
  test.each([
    ['Harbour café', 'harbour-cafe'],
    ['Café déjà vu', 'cafe-deja-vu'],
    ['  Hello, World!  ', 'hello-world'],
    ['Studio — notes', 'studio-notes'],
    ['100% real', '100-real'],
    ['---Hello---', 'hello'],
    ['A  B', 'a-b'],
    ['Already-slugged', 'already-slugged'],
    ['Ünïcode', 'unicode'],
    ['', ''],
  ])('%s becomes %s', (name, expected) => {
    expect(slugFromName(name)).toBe(expected);
  });

  test('stops at 40 characters and never ends in a hyphen', () => {
    const slug = slugFromName('The quick brown fox jumps over the lazy dog and keeps running');

    expect(slug).toBe('the-quick-brown-fox-jumps-over-the-lazy');
    expect(slug.length).toBeLessThanOrEqual(40);
  });

  test('the placeholder price and domain are exposed from one place', () => {
    expect(CLOUD_PRICE_LABEL).toBe('$8 a month');
    expect(CLOUD_DOMAIN).toBe('sparktype.site');
  });
});
