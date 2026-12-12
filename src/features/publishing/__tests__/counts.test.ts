import { describe, expect, it } from 'vitest';
import {
  addressWithoutProtocol,
  countPages,
  draftCountLine,
  pluralise,
  publishedCountLine,
} from '../counts';

function file(path: string, published: boolean | undefined) {
  return {
    path,
    frontmatter:
      published === undefined
        ? { title: path, layout: 'page' }
        : { title: path, layout: 'page', published },
  };
}

describe('pluralise', () => {
  it('handles zero, one and many', () => {
    expect(pluralise(0, 'page')).toBe('0 pages');
    expect(pluralise(1, 'page')).toBe('1 page');
    expect(pluralise(7, 'draft')).toBe('7 drafts');
  });

  it('accepts an irregular plural', () => {
    expect(pluralise(1, 'person', 'people')).toBe('1 person');
    expect(pluralise(2, 'person', 'people')).toBe('2 people');
  });
});

describe('publishedCountLine', () => {
  it('uses the singular verb for one page', () => {
    expect(publishedCountLine(1)).toBe('1 page is published');
  });

  it('uses the plural for zero and many', () => {
    expect(publishedCountLine(0)).toBe('0 pages are published');
    expect(publishedCountLine(12)).toBe('12 pages are published');
  });
});

describe('draftCountLine', () => {
  it('omits the draft clause at zero', () => {
    expect(draftCountLine(0)).toBeNull();
  });

  it('uses the singular for one draft', () => {
    expect(draftCountLine(1)).toBe('1 draft stays private');
  });

  it('uses the plural for many drafts', () => {
    expect(draftCountLine(3)).toBe('3 drafts stay private');
  });
});

describe('countPages', () => {
  it('counts published and draft files', () => {
    expect(
      countPages([
        file('content/home.md', true),
        file('content/about.md', undefined),
        file('content/team.md', false),
      ]),
    ).toEqual({ published: 2, drafts: 1 });
  });

  it('counts a homepage the person chose to publish as published', () => {
    expect(
      countPages([file('content/home.md', false), file('content/about.md', true)], 'content/home.md'),
    ).toEqual({ published: 2, drafts: 0 });
  });

  it('handles an empty site', () => {
    expect(countPages([])).toEqual({ published: 0, drafts: 0 });
  });
});

describe('addressWithoutProtocol', () => {
  it('strips the protocol and a trailing slash', () => {
    expect(addressWithoutProtocol('https://example.sparktype.site/')).toBe('example.sparktype.site');
    expect(addressWithoutProtocol('http://example.com')).toBe('example.com');
  });

  it('returns null for a missing or empty address', () => {
    expect(addressWithoutProtocol(null)).toBeNull();
    expect(addressWithoutProtocol('')).toBeNull();
    expect(addressWithoutProtocol('https://')).toBeNull();
  });
});
