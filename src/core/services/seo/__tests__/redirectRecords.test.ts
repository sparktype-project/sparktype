import { recordOldAddresses } from '../redirectRecords';

const move = (path: string, oldAddress: string, newAddress: string) => ({ path, oldAddress, newAddress });

describe('recordOldAddresses', () => {
  test('adds the old address to the moved page', () => {
    expect(recordOldAddresses({
      moves: [move('content/about/team.md', '/team', '/about/team')],
      frontmatterByPath: { 'content/about/team.md': { title: 'Team' } },
    })).toEqual([{ path: 'content/about/team.md', redirect_from: ['/team'] }]);
  });

  test('keeps existing entries and does not add a duplicate, however it was typed', () => {
    const result = recordOldAddresses({
      moves: [move('content/b.md', '/a', '/b')],
      frontmatterByPath: { 'content/b.md': { redirect_from: ['/old/', '/a?x=1'] } },
    });
    expect(result).toEqual([]); // '/a' is already there once normalised: nothing changes
    const result2 = recordOldAddresses({
      moves: [move('content/b.md', '/a2', '/b')],
      frontmatterByPath: { 'content/b.md': { redirect_from: ['/old'] } },
    });
    expect(result2).toEqual([{ path: 'content/b.md', redirect_from: ['/old', '/a2'] }]);
  });

  test('reads a single string and returns an array', () => {
    expect(recordOldAddresses({
      moves: [move('content/b.md', '/a', '/b')],
      frontmatterByPath: { 'content/b.md': { redirect_from: '/old' } },
    })).toEqual([{ path: 'content/b.md', redirect_from: ['/old', '/a'] }]);
  });

  test('moving back removes the entry that is now the page address', () => {
    expect(recordOldAddresses({
      moves: [move('content/a.md', '/b', '/a')],
      frontmatterByPath: { 'content/a.md': { redirect_from: ['/a', '/z'] } },
    })).toEqual([{ path: 'content/a.md', redirect_from: ['/z', '/b'] }]);
    expect(recordOldAddresses({
      moves: [move('content/a.md', '/b', '/a')],
      frontmatterByPath: { 'content/a.md': { redirect_from: ['/a'] } },
    })).toEqual([{ path: 'content/a.md', redirect_from: ['/b'] }]);
  });

  test('the list becomes undefined when nothing is left, so the key can be removed', () => {
    expect(recordOldAddresses({
      moves: [move('content/a.md', '/a', '/a')],
      frontmatterByPath: { 'content/a.md': { redirect_from: ['/a'] } },
    })).toEqual([{ path: 'content/a.md', redirect_from: undefined }]);
  });

  test('an unchanged address records nothing', () => {
    expect(recordOldAddresses({
      moves: [move('content/news.md', '/news', '/news')],
      frontmatterByPath: { 'content/news.md': { title: 'News' } },
    })).toEqual([]);
  });

  test('never records the site root, which cannot be redirected', () => {
    expect(recordOldAddresses({
      moves: [move('content/home.md', '/', '/home')],
      frontmatterByPath: { 'content/home.md': {} },
    })).toEqual([]);
  });

  test('a page with no frontmatter is skipped; every moved page is handled', () => {
    expect(recordOldAddresses({
      moves: [move('content/gone.md', '/a', '/b'), move('content/b/c.md', '/c', '/b/c')],
      frontmatterByPath: { 'content/b/c.md': {} },
    })).toEqual([{ path: 'content/b/c.md', redirect_from: ['/c'] }]);
  });

  test('moving twice accumulates both old addresses', () => {
    const first = recordOldAddresses({ moves: [move('content/b.md', '/a', '/b')], frontmatterByPath: { 'content/b.md': {} } });
    const second = recordOldAddresses({
      moves: [move('content/c.md', '/b', '/c')],
      frontmatterByPath: { 'content/c.md': { redirect_from: first[0].redirect_from } },
    });
    expect(second).toEqual([{ path: 'content/c.md', redirect_from: ['/a', '/b'] }]);
  });
});
