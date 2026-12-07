import { describe, expect, test } from 'vitest';
import type { StructureNode } from '@/core/types';
import { flattenStructure, searchSitePages } from '../linkSearch';

const structure: StructureNode[] = [
  {
    type: 'page',
    title: 'Home',
    path: '/',
    slug: '',
    children: [
      {
        type: 'page',
        title: 'About',
        path: '/about',
        slug: 'about',
        children: [
          {
            type: 'page',
            title: 'The team',
            path: '/about/team',
            slug: 'team',
          },
        ],
      },
      {
        type: 'page',
        title: 'Contact',
        path: '/contact',
        slug: 'contact',
      },
    ],
  },
  {
    type: 'page',
    title: 'Blog',
    path: '/blog',
    slug: 'blog',
  },
];

describe('flattenStructure', () => {
  test('walks nested children in order', () => {
    expect(flattenStructure(structure).map((page) => page.path)).toEqual([
      '/',
      '/about',
      '/about/team',
      '/contact',
      '/blog',
    ]);
  });

  test('handles an empty or missing structure', () => {
    expect(flattenStructure([])).toEqual([]);
    expect(flattenStructure(undefined)).toEqual([]);
  });
});

describe('searchSitePages', () => {
  test('matches a title case-insensitively', () => {
    expect(searchSitePages(structure, 'TEAM')).toEqual([
      { title: 'The team', path: '/about/team' },
    ]);
  });

  test('matches a path fragment, including nested pages', () => {
    expect(searchSitePages(structure, 'about').map((page) => page.path)).toEqual([
      '/about',
      '/about/team',
    ]);
  });

  test('returns the first pages for an empty query', () => {
    expect(searchSitePages(structure, '').map((page) => page.path)).toEqual([
      '/',
      '/about',
      '/about/team',
      '/contact',
      '/blog',
    ]);
  });

  test('respects the limit, including a zero limit', () => {
    expect(searchSitePages(structure, '', 2).map((page) => page.path)).toEqual(['/', '/about']);
    expect(searchSitePages(structure, '', 0)).toEqual([]);
  });

  test('returns nothing when no page matches', () => {
    expect(searchSitePages(structure, 'pricing')).toEqual([]);
  });

  test('uses slug-based page URLs, not the manifest content file paths', () => {
    const manifestStructure: StructureNode[] = [
      {
        type: 'page',
        title: 'Home',
        path: 'content/index.md',
        slug: '',
        children: [
          {
            type: 'page',
            title: 'Cards Test Page',
            path: 'content/cards-test-page.md',
            slug: 'cards-test-page',
          },
          {
            type: 'page',
            title: 'Blog',
            path: 'content/blog/index.md',
            slug: 'blog',
            children: [
              {
                type: 'page',
                title: 'Post',
                path: 'content/blog/post.md',
                slug: 'post',
              },
            ],
          },
        ],
      },
    ];

    expect(searchSitePages(manifestStructure, '').map((page) => page.path)).toEqual([
      '/',
      '/cards-test-page',
      '/blog',
      '/blog/post',
    ]);
  });
});
