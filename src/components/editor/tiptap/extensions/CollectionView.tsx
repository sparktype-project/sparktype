import { useEffect, useId, useMemo, useState } from 'react';
import { Node } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Input } from '@/core/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/core/components/ui/select';
import { useAppStore } from '@/core/state/useAppStore';
import { getCollectionContent, getCollections } from '@/core/services/collections.service';
import { getAvailableCollectionLayouts } from '@/core/services/collectionLayout.service';
import { getLayoutManifest } from '@/core/services/config/configHelpers.service';
import { getAppliedTagsForCollection } from '@/core/services/tags.service';
import { SimpleMultiSelect, type SimpleMultiSelectOption } from '@/features/editor/components/SimpleMultiSelect';
import { CardView, SegmentedSetting, SettingsPanel } from '../cards';
import {
  DEFAULT_COLLECTION_VIEW_ATTRS,
  parseCollectionViewAttrs,
  renderCollectionViewDirective,
} from '../helpers';
import { NODE_NAMES } from '../constants';

interface CollectionDefinition {
  id: string;
  name: string;
}

interface CollectionViewOptions {
  collections?: CollectionDefinition[];
  siteId?: string;
}

/** Work in any theme; the active theme's own list layouts are offered after them. */
const BUILT_IN_LAYOUT_OPTIONS = [
  { value: 'list-view', label: 'List' },
  { value: 'grid-view', label: 'Grid' },
];

export function CollectionViewNode(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, updateAttributes, selected, extension } = props;
  const siteId = extension.options.siteId as string | undefined;
  const siteData = useAppStore((state) => (siteId ? state.getSiteById(siteId) : undefined));
  const collections = useMemo(() => {
    if (siteData?.manifest) {
      return getCollections(siteData.manifest).map((collection) => ({
        id: collection.id,
        name: collection.name,
      }));
    }

    return (extension.options.collections as CollectionDefinition[] | undefined) ?? [];
  }, [extension.options.collections, siteData]);
  const maxItemsId = useId();

  const collectionValue =
    (node.attrs.collection as string) || DEFAULT_COLLECTION_VIEW_ATTRS.collection;
  const layoutValue = (node.attrs.layout as string) || DEFAULT_COLLECTION_VIEW_ATTRS.layout;
  const displayTypeValue =
    (node.attrs.displayType as string) || DEFAULT_COLLECTION_VIEW_ATTRS.displayType;
  const maxItemsValue = Number(node.attrs.maxItems) || DEFAULT_COLLECTION_VIEW_ATTRS.maxItems;
  const sortByValue = (node.attrs.sortBy as string) || DEFAULT_COLLECTION_VIEW_ATTRS.sortBy;
  const sortOrderValue =
    (node.attrs.sortOrder as string) || DEFAULT_COLLECTION_VIEW_ATTRS.sortOrder;
  const tagFilters = Array.isArray(node.attrs.tagFilters)
    ? (node.attrs.tagFilters as string[])
    : DEFAULT_COLLECTION_VIEW_ATTRS.tagFilters;

  const [themeLayoutOptions, setThemeLayoutOptions] = useState<Array<{ value: string; label: string }>>([]);

  const [availableDisplayTypes, setAvailableDisplayTypes] = useState<Array<{
    value: string;
    label: string;
    description?: string;
    isDefault?: boolean;
  }>>([]);

  const selectedCollection = useMemo(
    () => collections.find((collection) => collection.id === collectionValue),
    [collections, collectionValue],
  );

  const collectionTagFilters = useMemo(() => {
    if (!siteData || !selectedCollection) {
      return [];
    }

    const collectionItems = getCollectionContent(siteData, selectedCollection.id);
    return getAppliedTagsForCollection(siteData, selectedCollection.id, collectionItems);
  }, [siteData, selectedCollection]);

  const availableTagOptions = useMemo(() => {
    return collectionTagFilters.flatMap(({ tagGroup, tags }) =>
      tags.map((tag) => ({
        groupId: tagGroup.id,
        groupName: tagGroup.name,
        label: tag.name,
        value: tag.id,
      })),
    );
  }, [collectionTagFilters]);

  useEffect(() => {
    if (!siteData) return;
    let cancelled = false;
    void getAvailableCollectionLayouts(siteData).then((layouts) => {
      if (cancelled) return;
      setThemeLayoutOptions(
        layouts
          .filter((layout) => !BUILT_IN_LAYOUT_OPTIONS.some((option) => option.value === layout.id))
          .map((layout) => ({ value: layout.id, label: layout.name })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [siteData]);

  useEffect(() => {
    async function loadDisplayTypes() {
      if (!siteData || !selectedCollection) {
        setAvailableDisplayTypes([]);
        return;
      }

      const collection = getCollections(siteData.manifest).find((item) => item.id === selectedCollection.id);
      const itemLayoutId = collection?.defaultItemLayout;
      if (!itemLayoutId) {
        setAvailableDisplayTypes([]);
        return;
      }

      try {
        const itemLayoutManifest = await getLayoutManifest(siteData, itemLayoutId);
        if (!itemLayoutManifest?.partials) {
          setAvailableDisplayTypes([]);
          return;
        }

        setAvailableDisplayTypes(itemLayoutManifest.partials.map((partial) => {
          const pathParts = partial.path.split('/');
          const filename = pathParts[pathParts.length - 1]?.replace('.hbs', '') || '';
          return {
            value: filename,
            label: partial.name,
            description: partial.description,
            isDefault: partial.isDefault,
          };
        }));
      } catch (error) {
        console.error('[CollectionView] Failed to load display types:', error);
        setAvailableDisplayTypes([]);
      }
    }

    void loadDisplayTypes();
  }, [siteData, selectedCollection]);

  const defaultDisplayType = useMemo(() => {
    const defaultPartial = availableDisplayTypes.find((type) => type.isDefault);
    return defaultPartial?.value || availableDisplayTypes[0]?.value || '';
  }, [availableDisplayTypes]);

  const settings = (
    <SettingsPanel>
      <div className="card-settings__row">
        <span className="card-settings__label">Collection</span>
        <Select
          value={collectionValue}
          onValueChange={(value) =>
            updateAttributes({
              collection: value,
              displayType: '',
              tagFilters: [],
            })
          }
        >
          <SelectTrigger aria-label="Collection">
            <SelectValue placeholder="Select a collection" />
          </SelectTrigger>
          <SelectContent>
            {collections.map((collection) => (
              <SelectItem key={collection.id} value={collection.id}>
                {collection.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <SegmentedSetting
        label="Layout"
        options={[...BUILT_IN_LAYOUT_OPTIONS, ...themeLayoutOptions]}
        value={layoutValue}
        onChange={(value) => updateAttributes({ layout: value })}
      />

      <div className="card-settings__row">
        <span className="card-settings__label">Display type</span>
        <Select
          value={displayTypeValue || defaultDisplayType}
          onValueChange={(value) => updateAttributes({ displayType: value })}
          disabled={availableDisplayTypes.length === 0}
        >
          <SelectTrigger aria-label="Display type">
            <SelectValue placeholder="Select display type" />
          </SelectTrigger>
          <SelectContent>
            {availableDisplayTypes.map((displayType) => (
              <SelectItem key={displayType.value} value={displayType.value}>
                {displayType.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="collection-view-card__columns">
        <div className="card-settings__row">
          <label htmlFor={maxItemsId} className="card-settings__label">
            Max items
          </label>
          <Input
            id={maxItemsId}
            type="number"
            min={1}
            value={maxItemsValue}
            onChange={(event) => {
              const nextMaxItems = Number(event.target.value);
              updateAttributes({
                maxItems:
                  Number.isFinite(nextMaxItems) && nextMaxItems > 0
                    ? Math.floor(nextMaxItems)
                    : DEFAULT_COLLECTION_VIEW_ATTRS.maxItems,
              });
            }}
          />
        </div>

        <div className="card-settings__row">
          <span className="card-settings__label">Tag filters</span>
          <SimpleMultiSelect
            options={availableTagOptions as SimpleMultiSelectOption[]}
            selected={tagFilters}
            onChange={(nextTagFilters) => updateAttributes({ tagFilters: nextTagFilters })}
            placeholder={availableTagOptions.length > 0 ? 'Select tags...' : 'No tags available'}
            className="w-full"
          />
        </div>
      </div>

      <div className="collection-view-card__columns">
        <div className="card-settings__row">
          <span className="card-settings__label">Sort by</span>
          <Select
            value={sortByValue}
            onValueChange={(value) => updateAttributes({ sortBy: value })}
          >
            <SelectTrigger aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="date">date</SelectItem>
              <SelectItem value="title">title</SelectItem>
              <SelectItem value="order">order</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="card-settings__row">
          <span className="card-settings__label">Sort order</span>
          <Select
            value={sortOrderValue}
            onValueChange={(value) => updateAttributes({ sortOrder: value })}
          >
            <SelectTrigger aria-label="Sort order">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="asc">asc</SelectItem>
              <SelectItem value="desc">desc</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </SettingsPanel>
  );

  return (
    <CardView selected={selected} label="Collection view" settings={settings}>
      <div className="collection-view-card" contentEditable={false}>
        <div className="collection-view-card__title">Collection view</div>
        <div className="collection-view-card__name">
          {selectedCollection?.name || collectionValue || 'No collection selected'}
        </div>
        {collectionValue ? (
          <div className="collection-view-card__meta">
            {layoutValue} · up to {maxItemsValue} items · {sortByValue} {sortOrderValue}
          </div>
        ) : null}
      </div>
    </CardView>
  );
}

export const CollectionView = Node.create<CollectionViewOptions>({
  name: NODE_NAMES.collectionView,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      collections: [],
      siteId: undefined,
    };
  },

  addAttributes() {
    return {
      collection: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.collection,
      },
      layout: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.layout,
      },
      displayType: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.displayType,
      },
      maxItems: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.maxItems,
      },
      sortBy: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.sortBy,
      },
      sortOrder: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.sortOrder,
      },
      tagFilters: {
        default: DEFAULT_COLLECTION_VIEW_ATTRS.tagFilters,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-collection-view]',
        getAttrs: (element) => ({
          collection: element.getAttribute('data-collection') ?? DEFAULT_COLLECTION_VIEW_ATTRS.collection,
          layout: element.getAttribute('data-layout') ?? DEFAULT_COLLECTION_VIEW_ATTRS.layout,
          displayType: element.getAttribute('data-display-type') ?? DEFAULT_COLLECTION_VIEW_ATTRS.displayType,
          maxItems: Number(element.getAttribute('data-max-items')) || DEFAULT_COLLECTION_VIEW_ATTRS.maxItems,
          sortBy: element.getAttribute('data-sort-by') ?? DEFAULT_COLLECTION_VIEW_ATTRS.sortBy,
          sortOrder: element.getAttribute('data-sort-order') ?? DEFAULT_COLLECTION_VIEW_ATTRS.sortOrder,
          tagFilters: (element.getAttribute('data-tag-filters') || '')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const tagFilters = Array.isArray(HTMLAttributes.tagFilters)
      ? (HTMLAttributes.tagFilters as string[]).join(',')
      : '';

    return [
      'div',
      {
        'data-collection-view': 'true',
        'data-collection': HTMLAttributes.collection,
        'data-layout': HTMLAttributes.layout,
        'data-display-type': HTMLAttributes.displayType,
        'data-max-items': String(HTMLAttributes.maxItems ?? DEFAULT_COLLECTION_VIEW_ATTRS.maxItems),
        'data-sort-by': HTMLAttributes.sortBy,
        'data-sort-order': HTMLAttributes.sortOrder,
        'data-tag-filters': tagFilters,
      },
    ];
  },

  markdownTokenName: 'collection_view',

  markdownTokenizer: {
    name: 'collection_view',
    level: 'block',
    start(src: string) {
      const match = src.match(/:::?collection_view\{/);
      return match?.index ?? -1;
    },
    tokenize(src: string) {
      const match = /^(::collection_view|:::collection_view)\{([^}\n]*)\}(?:\n:::\s*)?(?:\n{0,2})?/.exec(src);

      if (!match) {
        return undefined;
      }

      return {
        type: 'collection_view',
        raw: match[0],
        attributes: match[2] ?? '',
      };
    },
  },

  parseMarkdown: (token, helpers) => {
    const attrs = parseCollectionViewAttrs(String(token.attributes || ''));
    return helpers.createNode(NODE_NAMES.collectionView, attrs);
  },

  renderMarkdown: (node) => renderCollectionViewDirective(node.attrs ?? {}),
  addNodeView() {
    return ReactNodeViewRenderer(CollectionViewNode);
  },
});
