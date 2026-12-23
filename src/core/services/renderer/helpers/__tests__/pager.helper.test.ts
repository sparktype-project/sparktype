import { describe, expect, test } from 'vitest';
import type { LocalSiteData } from '@/core/types';
import fs from 'node:fs';
import path from 'node:path';
import { pagerHelper } from '../pager.helper';

const pager = (data: unknown) => String(pagerHelper({} as LocalSiteData).pager(data, {}));
const middle = {
  currentPage: 2, totalPages: 3, totalItems: 9, itemsPerPage: 3,
  hasPrevPage: true, hasNextPage: true, prevPageUrl: '../index.html', nextPageUrl: '../3/index.html',
};

describe('pager', () => {
  test('is a labelled navigation with previous and next links', () => {
    document.body.innerHTML = pager(middle);
    const nav = document.querySelector('nav')!;
    expect(nav).toHaveAttribute('aria-label', 'Pagination');
    expect(nav.querySelector('a[rel="prev"]')).toHaveAttribute('href', '../index.html');
    expect(nav.querySelector('a[rel="next"]')).toHaveAttribute('href', '../3/index.html');
    expect(nav).toHaveTextContent('Page 2 of 3');
  });

  test('has no link past either end, and nothing for a single page', () => {
    document.body.innerHTML = pager({ ...middle, currentPage: 1, hasPrevPage: false });
    expect(document.querySelector('a[rel="prev"]')).toBeNull();
    expect(pager({ ...middle, currentPage: 1, totalPages: 1 })).toBe('');
  });

  test.each(['sparksite', 'sparkdocs', 'reading-cat'])('every class it uses is styled by %s', (theme) => {
    const css = fs.readFileSync(path.resolve(`themes/${theme}/src/blocks.css`), 'utf8');
    document.body.innerHTML = pager(middle) + pager({ ...middle, hasPrevPage: false });
    const classes = new Set([...document.querySelectorAll('[class]')].flatMap((el) => [...el.classList]));
    expect(classes.size).toBeGreaterThan(0);
    for (const name of classes) expect(css).toContain(`.${name}`);
  });
});
