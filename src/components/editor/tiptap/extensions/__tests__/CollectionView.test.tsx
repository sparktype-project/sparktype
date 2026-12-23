import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ReactNodeViewProps } from '@tiptap/react';
import { CollectionViewNode } from '../CollectionView';
import { renderCollectionViewDirective } from '../../helpers';
import { useAppStore } from '@/core/state/useAppStore';
import { getAvailableLayouts, getLayoutManifest } from '@/core/services/config/configHelpers.service';

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: vi.fn(),
}));

vi.mock('@/core/services/config/configHelpers.service', async () => {
  const actual = await vi.importActual<typeof import('@/core/services/config/configHelpers.service')>(
    '@/core/services/config/configHelpers.service',
  );

  return {
    ...actual,
    getLayoutManifest: vi.fn(),
    getAvailableLayouts: vi.fn(async () => []),
  };
});

vi.mock('@/features/editor/components/SimpleMultiSelect', () => ({
  SimpleMultiSelect: ({
    options,
    selected,
  }: {
    options: Array<{ label: string; value: string }>;
    selected: string[];
  }) => (
    <div>
      <div data-testid="selected-tag-filters">{selected.join(',')}</div>
      <ul>
        {options.map((option) => (
          <li key={option.value}>{option.label}</li>
        ))}
      </ul>
    </div>
  ),
}));

const mockUseAppStore = vi.mocked(useAppStore);
const mockGetLayoutManifest = vi.mocked(getLayoutManifest);
const pointerCaptureProto = Element.prototype as Element & {
  hasPointerCapture?: (pointerId: number) => boolean;
  setPointerCapture?: (pointerId: number) => void;
  releasePointerCapture?: (pointerId: number) => void;
  scrollIntoView?: (arg?: boolean | ScrollIntoViewOptions) => void;
};

const site = {
  siteId: 'site-1',
  manifest: {
    siteId: 'site-1',
    generatorVersion: '1.0.0',
    title: 'Fixture Site',
    description: 'Fixture',
    theme: { name: 'starter', config: {} },
    structure: [],
    collections: [
      {
        id: 'posts',
        name: 'Posts',
        contentPath: 'content/posts',
        defaultItemLayout: 'post',
      },
      {
        id: 'news',
        name: 'News',
        contentPath: 'content/news',
        defaultItemLayout: 'news-post',
      },
    ],
    collectionItems: [],
    tagGroups: [
      { id: 'topic', name: 'Topic', applicableCollections: ['posts'] },
      { id: 'series', name: 'Series', applicableCollections: ['posts'] },
      { id: 'region', name: 'Region', applicableCollections: ['news'] },
    ],
    tags: [
      { id: 'topic-news', name: 'News', groupId: 'topic' },
      { id: 'topic-guides', name: 'Guides', groupId: 'topic' },
      { id: 'series-alpha', name: 'Alpha', groupId: 'series' },
      { id: 'region-emea', name: 'EMEA', groupId: 'region' },
    ],
  },
  contentFiles: [
    {
      path: 'content/posts/post-one.md',
      slug: 'posts/post-one',
      frontmatter: {
        title: 'Post one',
        layout: 'post',
        tags: {
          topic: ['topic-news'],
          series: ['series-alpha'],
        },
      },
      content: 'Post one body',
    },
    {
      path: 'content/posts/post-two.md',
      slug: 'posts/post-two',
      frontmatter: {
        title: 'Post two',
        layout: 'post',
        tags: {
          topic: ['topic-guides'],
        },
      },
      content: 'Post two body',
    },
    {
      path: 'content/news/story-one.md',
      slug: 'news/story-one',
      frontmatter: {
        title: 'Story one',
        layout: 'news-post',
        tags: {
          region: ['region-emea'],
        },
      },
      content: 'Story one body',
    },
  ],
};

type CollectionNodeViewProps = ReactNodeViewProps<HTMLDivElement>;

function createProps(): CollectionNodeViewProps {
  return {
    editor: {} as CollectionNodeViewProps['editor'],
    node: {
      attrs: {
        collection: 'posts',
        layout: 'list-view',
        displayType: '',
        maxItems: 10,
        sortBy: 'date',
        sortOrder: 'desc',
        tagFilters: ['topic-news'],
      },
    } as unknown as CollectionNodeViewProps['node'],
    decorations: [],
    selected: false,
    extension: {
      options: {
        siteId: 'site-1',
      },
    } as CollectionNodeViewProps['extension'],
    getPos: vi.fn(),
    updateAttributes: vi.fn(),
    deleteNode: vi.fn(),
    view: {} as CollectionNodeViewProps['view'],
    innerDecorations: {} as CollectionNodeViewProps['innerDecorations'],
    HTMLAttributes: {},
    ref: createRef<HTMLDivElement>(),
  };
}

function createSelectedProps(): CollectionNodeViewProps {
  const props = createProps();
  props.selected = true;
  return props;
}

describe('renderCollectionViewDirective', () => {
  // Captured from the implementation before the settings panel change. These
  // outputs are the stored-markdown contract and must never shift.

  test('serializes defaults byte-for-byte', () => {
    expect(renderCollectionViewDirective({})).toBe(
      '::collection_view{layout="list-view" maxItems="10" sortBy="date" sortOrder="desc"}',
    );
  });

  test('serializes every field byte-for-byte', () => {
    expect(
      renderCollectionViewDirective({
        collection: 'posts',
        layout: 'grid-view',
        displayType: 'card',
        maxItems: 6,
        sortBy: 'title',
        sortOrder: 'asc',
        tagFilters: ['topic-news', 'topic-guides'],
      }),
    ).toBe(
      '::collection_view{collection="posts" layout="grid-view" displayType="card" maxItems="6" sortBy="title" sortOrder="asc" tagFilters="topic-news,topic-guides"}',
    );
  });

  test('serializes tag filters with default layout fields byte-for-byte', () => {
    expect(
      renderCollectionViewDirective({
        collection: 'news',
        tagFilters: ['region-emea'],
      }),
    ).toBe(
      '::collection_view{collection="news" layout="list-view" maxItems="10" sortBy="date" sortOrder="desc" tagFilters="region-emea"}',
    );
  });
});

describe('CollectionViewNode', () => {
  beforeEach(() => {
    pointerCaptureProto.hasPointerCapture = vi.fn(() => false);
    pointerCaptureProto.setPointerCapture = vi.fn();
    pointerCaptureProto.releasePointerCapture = vi.fn();
    pointerCaptureProto.scrollIntoView = vi.fn();

    mockUseAppStore.mockImplementation((selector: unknown) => {
      const state = {
        getSiteById: () => site,
      };

      if (typeof selector === 'function') {
        return selector(state);
      }

      return state;
    });

    mockGetLayoutManifest.mockResolvedValue({
      id: 'post',
      name: 'Post',
      layoutType: 'item',
      partials: [
        { path: 'card.hbs', name: 'Card', isDefault: true },
        { path: 'hero.hbs', name: 'Hero' },
      ],
    } as Awaited<ReturnType<typeof getLayoutManifest>>);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('shows the inline settings panel below a selected card and no dialog', () => {
    render(<CollectionViewNode {...createSelectedProps()} />);

    expect(screen.getByRole('region', { name: /collection view settings/i })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /configure/i })).not.toBeInTheDocument();
  });

  test('hides the settings panel while the card is not selected', () => {
    render(<CollectionViewNode {...createProps()} />);

    expect(screen.queryByRole('region', { name: /collection view settings/i })).not.toBeInTheDocument();
  });

  test('changing max items calls updateAttributes with the new number', () => {
    const props = createSelectedProps();
    render(<CollectionViewNode {...props} />);

    fireEvent.change(screen.getByLabelText('Max items'), { target: { value: '6' } });

    expect(props.updateAttributes).toHaveBeenCalledWith({ maxItems: 6 });
  });

  test('shows layout, display type, and tag filter options from the selected collection content type', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const props = createSelectedProps();

    render(<CollectionViewNode {...props} />);

    await user.click(screen.getByRole('button', { name: 'Grid' }));
    expect(props.updateAttributes).toHaveBeenCalledWith({ layout: 'grid-view' });

    await user.click(screen.getByRole('combobox', { name: 'Display type' }));

    expect(await screen.findByRole('option', { name: 'Card' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Hero' })).toBeInTheDocument();

    expect(screen.getByText('News')).toBeInTheDocument();
    expect(screen.getByText('Guides')).toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('EMEA')).not.toBeInTheDocument();
  });

  test("offers the theme's own list layouts beside List and Grid", async () => {
    vi.mocked(getAvailableLayouts).mockResolvedValue([
      { id: 'list-view', name: 'List view', layoutType: 'list' },
      { id: 'book-grid', name: 'Book grid', layoutType: 'list' },
      { id: 'page', name: 'Page', layoutType: 'page' },
    ] as Awaited<ReturnType<typeof getAvailableLayouts>>);
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const props = createSelectedProps();
    render(<CollectionViewNode {...props} />);

    await user.click(await screen.findByRole('button', { name: 'Book grid' }));
    expect(props.updateAttributes).toHaveBeenCalledWith({ layout: 'book-grid' });

    const group = screen.getByRole('group', { name: 'Layout' });
    expect([...group.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['List', 'Grid', 'Book grid']);
  });

  test('keeps the placeholder when no collection is selected', () => {
    const props = createSelectedProps();
    props.node = {
      attrs: {
        collection: '',
        layout: 'list-view',
        displayType: '',
        maxItems: 10,
        sortBy: 'date',
        sortOrder: 'desc',
        tagFilters: [],
      },
    } as unknown as CollectionNodeViewProps['node'];

    render(<CollectionViewNode {...props} />);

    expect(screen.getByText('No collection selected')).toBeInTheDocument();
  });
});
