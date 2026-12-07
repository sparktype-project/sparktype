import { describe, expect, test, vi } from 'vitest';
import type { Editor, Range } from '@tiptap/core';
import {
  filterCards,
  getCards,
  groupCards,
  parseSlashQuery,
  registerCard,
  type CardDefinition,
} from '../cardRegistry';

function makeCard(overrides: Partial<CardDefinition>): CardDefinition {
  return {
    id: 'test-card',
    title: 'Test card',
    description: 'A card used by tests',
    group: 'cards',
    keywords: [],
    icon: null,
    insert: () => {},
    ...overrides,
  };
}

describe('parseSlashQuery', () => {
  test('splits the command from its parameter at the first space', () => {
    expect(parseSlashQuery('image https://x.com/a.png')).toEqual({
      command: 'image',
      param: 'https://x.com/a.png',
    });
  });

  test('returns only the command when there is no parameter', () => {
    expect(parseSlashQuery('table')).toEqual({ command: 'table' });
  });

  test('keeps later spaces inside the parameter', () => {
    expect(parseSlashQuery('cta Get started now')).toEqual({
      command: 'cta',
      param: 'Get started now',
    });
  });
});

describe('filterCards', () => {
  test('matches keywords and ignores case', () => {
    const ids = filterCards(getCards(), 'PHOTO').map((card) => card.id);

    expect(ids).toContain('image');
  });

  test('matches titles', () => {
    const ids = filterCards(getCards(), 'heading').map((card) => card.id);

    expect(ids).toEqual(['heading-1', 'heading-2', 'heading-3']);
  });

  test('ignores the parameter when filtering a typed command', () => {
    const ids = filterCards(getCards(), 'image https://x.com/a.png').map((card) => card.id);

    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith('image'))).toBe(true);
  });

  test('returns no cards for a query that matches nothing', () => {
    expect(filterCards(getCards(), 'zzz-not-a-card')).toEqual([]);
  });

  test('keeps registry order', () => {
    const ids = filterCards(getCards(), '').map((card) => card.id);

    expect(ids).toEqual(getCards().map((card) => card.id));
  });
});

describe('groupCards', () => {
  test('orders groups text, media, cards, layout, embeds and drops empty ones', () => {
    const groups = groupCards([
      makeCard({ id: 'embed', group: 'embeds' }),
      makeCard({ id: 'card', group: 'cards' }),
      makeCard({ id: 'layout', group: 'layout' }),
      makeCard({ id: 'media', group: 'media' }),
      makeCard({ id: 'text', group: 'text' }),
    ]);

    expect(groups.map((group) => group.group)).toEqual([
      'text',
      'media',
      'cards',
      'layout',
      'embeds',
    ]);
    expect(groups.map((group) => group.label)).toEqual([
      'Text',
      'Media',
      'Cards',
      'Layout',
      'Embeds',
    ]);
  });

  test('drops groups with no cards', () => {
    const groups = groupCards([
      makeCard({ id: 'layout', group: 'layout' }),
      makeCard({ id: 'text', group: 'text' }),
    ]);

    expect(groups.map((group) => group.group)).toEqual(['text', 'layout']);
    expect(groups.every((group) => group.items.length > 0)).toBe(true);
  });
});

describe('the default registry', () => {
  test('contains the editing blocks the editor offers', () => {
    const ids = getCards().map((card) => card.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        'paragraph',
        'heading-1',
        'heading-2',
        'heading-3',
        'bullet-list',
        'ordered-list',
        'blockquote',
        'code-block',
        'divider',
        'table',
        'image',
        'image-url',
        'video',
        'video-url',
        'collection-view',
        'columns',
      ]),
    );
  });

  test('every card has a description, a keyword list and a group', () => {
    for (const card of getCards()) {
      expect(card.description.length).toBeGreaterThan(0);
      expect(Array.isArray(card.keywords)).toBe(true);
      expect(card.group).toBeTruthy();
    }
  });

  test('registerCard adds new cards and replaces an existing id in place', () => {
    const originalCount = getCards().length;
    const added = makeCard({ id: 'test-registered' });

    registerCard(added);
    expect(getCards().map((card) => card.id)).toContain('test-registered');
    expect(getCards().length).toBe(originalCount + 1);

    const replacement = makeCard({ id: 'test-registered', title: 'Replaced' });
    registerCard(replacement);

    expect(getCards().length).toBe(originalCount + 1);
    expect(getCards().find((card) => card.id === 'test-registered')?.title).toBe('Replaced');
  });
});

describe('card insert handlers', () => {
  test('image accepts a URL parameter while the upload entry does not', () => {
    const cards = getCards();

    expect(cards.find((card) => card.id === 'image')?.acceptsParam).toBe(true);
    expect(cards.find((card) => card.id === 'video')?.acceptsParam).toBe(true);
    expect(cards.find((card) => card.id === 'table')?.acceptsParam).toBeUndefined();
  });

  test('headings apply the matching level through the editor chain', () => {
    const setHeading = vi.fn();
    const chain = {
      focus: vi.fn(() => chain),
      deleteRange: vi.fn(() => chain),
      setHeading: setHeading.mockImplementation(() => chain),
      run: vi.fn(),
    };
    const editor = { chain: vi.fn(() => chain) } as unknown as Editor;
    const range: Range = { from: 1, to: 2 };

    getCards().find((card) => card.id === 'heading-2')?.insert({ editor, range });

    expect(setHeading).toHaveBeenCalledWith({ level: 2 });
    expect(chain.run).toHaveBeenCalled();
  });
});
