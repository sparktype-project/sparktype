import { slugify } from '../utils';

describe('slugify', () => {
  test('makes words into a web address', () => {
    expect(slugify('Our Team & Story')).toBe('our-team-story');
  });

  test('keeps no hyphens at either end', () => {
    expect(slugify('-about-')).toBe('about');
    expect(slugify('  ! About us !  ')).toBe('about-us');
  });

  test('text with no letters or numbers in it becomes empty', () => {
    expect(slugify('！？')).toBe('');
    expect(slugify('---')).toBe('');
  });
});
