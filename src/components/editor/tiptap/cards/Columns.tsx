import { type CSSProperties, useId } from 'react';
import { Node, type JSONContent } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { Document } from '@tiptap/extension-document';
import { Button } from '@/core/components/ui/button';
import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  SPACING_TOKENS,
  columnsAttrs,
  mergeOverflowColumns,
  normalizeColumns,
  type SpacingToken,
} from '@/core/services/renderer/columnsContract';
import {
  DEFAULT_FIGURE_WIDTH,
  normalizeFigureWidth,
} from '@/core/services/renderer/figureContract';
import type { PaletteColor } from '@/core/types';
import { NODE_NAMES } from '../constants';
import { CardView } from './CardView';
import { countChangeCaretPos, setColumnCount } from './columnsEdit';
import { createContainerDirective, renderContainerDirective } from './directives';
import { FIGURE_WIDTH_OPTIONS } from './Figure';
import { ColorSetting, SegmentedSetting, SettingsPanel } from './SettingsPanel';
import { usePalette } from './usePalette';

/**
 * The `::::columns` card: a grid of `:::column` containers.
 *
 * ```text
 * ::::columns{count="6" tablet="3" mobile="2" gap="lg" bg="blue" width="wide"}
 * :::column
 * First column
 * :::
 * ::::
 * ```
 *
 * Children are authoritative. On read the editor repairs `count` from the
 * number of `:::column` children, folds anything past twelve into the twelfth,
 * and moves content written directly inside the block into the last column,
 * exactly as the renderer does. On write the serializer picks a fence longer
 * than any container inside, because `remark-directive` needs a strictly
 * longer outer fence to nest.
 *
 * A `columns` node is not a `block`: it belongs to the `columnsBlock` group and
 * `column` content is `block+`, so a columns card can never be nested inside a
 * column. The document content expression is widened to allow the group at the
 * top level.
 */

const NODE_NAME = NODE_NAMES.columns;
const COLUMN_NODE = NODE_NAMES.column;

const DEFAULT_COUNT = 3;
const NO_BACKGROUND = 'none';

const columnsDirective = createContainerDirective(NODE_NAME);
const columnDirective = createContainerDirective(COLUMN_NODE);

/** The document accepts columns at the top level while column content does not. */
export const ColumnsDocument = Document.extend({ content: '(block | columnsBlock)+' });

const SPACING_REM: Record<SpacingToken, string> = {
  none: '0',
  sm: '0.5rem',
  md: '1rem',
  lg: '2rem',
  xl: '4rem',
};

const SPACING_OPTIONS: ReadonlyArray<{ value: SpacingToken; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'sm', label: 'Small' },
  { value: 'md', label: 'Medium' },
  { value: 'lg', label: 'Large' },
  { value: 'xl', label: 'Extra large' },
];

function toSpacingToken(value: string): SpacingToken {
  return (SPACING_TOKENS as readonly string[]).includes(value) ? (value as SpacingToken) : 'md';
}

/** The longest `:::`-style fence anywhere in the markdown, or 0 when there is none. */
function longestFence(markdown: string): number {
  const fences = markdown.match(/^:{3,}/gm) ?? [];

  return fences.reduce((longest, fence) => Math.max(longest, fence.length), 0);
}

function isColumnNode(node: JSONContent): boolean {
  return node.type === COLUMN_NODE;
}

function withParagraph(content: JSONContent[] | undefined): JSONContent[] {
  return content && content.length > 0 ? content : [{ type: 'paragraph' }];
}

function appendContent(column: JSONContent, extra: JSONContent): JSONContent {
  return {
    ...column,
    content: [...(column.content ?? []), ...(extra.content ?? [])],
  };
}

/** Read the children of a `::::columns` token into columns plus repaired settings. */
function readColumnsToken(
  token: Parameters<typeof columnsDirective.tokenFor>[0],
  helpers: Parameters<typeof columnsDirective.tokenFor>[1],
) {
  const parsed = columnsDirective.tokenFor(token, helpers);
  const parsedColumns = parsed.content
    .filter((child) => isColumnNode(child))
    .map((child) => ({ ...child, content: withParagraph(child.content) }));
  const looseContent = parsed.content.filter((child) => !isColumnNode(child));
  const columns = mergeOverflowColumns(parsedColumns, appendContent);

  if (columns.length === 0) {
    columns.push({ type: COLUMN_NODE, content: withParagraph(looseContent) });
  } else if (looseContent.length > 0) {
    const lastIndex = columns.length - 1;
    columns[lastIndex] = {
      ...columns[lastIndex],
      content: [...(columns[lastIndex].content ?? []), ...looseContent],
    };
  }

  return {
    attrs: normalizeColumns({ ...parsed.attrs, count: columns.length }),
    content: columns,
  };
}

export interface ColumnsOptions {
  siteId?: string;
}

function paletteColorOptions(palette: PaletteColor[]) {
  return palette.map((entry) => ({
    name: entry.name,
    label: entry.label,
    swatch: { bg: entry.bg, border: entry.border },
  }));
}

/** A compact −/value/+ stepper for the count controls. */
function CountSetting({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const id = useId();

  return (
    <div className="card-settings__row">
      <span id={id} className="card-settings__label">
        {label}
      </span>
      <div className="card-settings__stepper" role="group" aria-labelledby={id}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </Button>
        <span className="card-settings__stepper-value" aria-live="polite">
          {value}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </Button>
      </div>
    </div>
  );
}

export function ColumnsNodeView(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, selected, updateAttributes, extension, editor, getPos } = props;
  const siteId = (extension.options.siteId as string | undefined) ?? '';
  const palette = usePalette(siteId);
  const settings = normalizeColumns(node.attrs ?? {});
  const count = Math.min(COLUMNS_MAX, Math.max(COLUMNS_MIN, node.childCount));
  const tablet = Math.min(settings.tablet, count);
  const mobile = Math.min(settings.mobile, count);
  const width = normalizeFigureWidth(settings.width);
  const paletteEntry = settings.bg
    ? palette.find((entry) => entry.name === settings.bg)
    : undefined;
  const cardStyle = {
    '--columns-editor-count': String(count),
    '--columns-editor-gap': SPACING_REM[settings.gap],
    '--columns-editor-padding': SPACING_REM[settings.padding],
    '--columns-editor-margin': SPACING_REM[settings.margin],
    ...(paletteEntry
      ? { '--columns-editor-bg': paletteEntry.bg, '--columns-editor-fg': paletteEntry.fg }
      : {}),
  } as CSSProperties;
  const className = `card-columns${
    width === DEFAULT_FIGURE_WIDTH ? '' : ` card-columns--${width}`
  }`;
  const backgroundOptions = [
    {
      name: NO_BACKGROUND,
      label: 'None',
      swatch: { bg: 'transparent', border: 'currentColor' },
    },
    ...paletteColorOptions(palette),
  ];

  const changeCount = (next: number) => {
    const pos = getPos();

    if (typeof pos !== 'number') {
      return;
    }

    const previousCount = node.childCount;
    const tr = setColumnCount(editor.state.tr, pos, next);

    if (tr.docChanged) {
      // Keep the card active and land the caret where the change happened:
      // in the new column when raising, at the end of the merged content when
      // lowering. A selection change adds no step.
      const caret = countChangeCaretPos(tr.doc, pos, previousCount);

      if (caret !== null) {
        const raising = (tr.doc.nodeAt(pos)?.childCount ?? previousCount) > previousCount;
        tr.setSelection(Selection.near(tr.doc.resolve(caret), raising ? 1 : -1));
      }

      editor.view.dispatch(tr);
    }
  };

  return (
    <CardView
      selected={selected}
      label="Columns"
      settings={
        <SettingsPanel>
          <CountSetting
            label="Columns"
            value={count}
            min={COLUMNS_MIN}
            max={COLUMNS_MAX}
            onChange={changeCount}
          />
          <CountSetting
            label="Tablet columns"
            value={tablet}
            min={COLUMNS_MIN}
            max={count}
            onChange={(value) => updateAttributes({ tablet: Math.min(value, count) })}
          />
          <CountSetting
            label="Mobile columns"
            value={mobile}
            min={COLUMNS_MIN}
            max={count}
            onChange={(value) => updateAttributes({ mobile: Math.min(value, count) })}
          />
          <SegmentedSetting
            label="Gap"
            options={SPACING_OPTIONS.map((option) => ({ ...option }))}
            value={settings.gap}
            onChange={(value) => updateAttributes({ gap: toSpacingToken(value) })}
          />
          <SegmentedSetting
            label="Padding"
            options={SPACING_OPTIONS.map((option) => ({ ...option }))}
            value={settings.padding}
            onChange={(value) => updateAttributes({ padding: toSpacingToken(value) })}
          />
          <SegmentedSetting
            label="Margin"
            options={SPACING_OPTIONS.map((option) => ({ ...option }))}
            value={settings.margin}
            onChange={(value) => updateAttributes({ margin: toSpacingToken(value) })}
          />
          <ColorSetting
            label="Background"
            options={backgroundOptions}
            value={settings.bg ?? NO_BACKGROUND}
            onChange={(name) =>
              updateAttributes({ bg: name === NO_BACKGROUND ? null : name })
            }
          />
          <SegmentedSetting
            label="Width"
            options={FIGURE_WIDTH_OPTIONS.map((option) => ({ ...option }))}
            value={width}
            onChange={(value) => updateAttributes({ width: normalizeFigureWidth(value) })}
          />
        </SettingsPanel>
      }
    >
      <div className={className} style={cardStyle}>
        <NodeViewContent className="card-columns__grid" />
      </div>
    </CardView>
  );
}

/** One grid cell inside a columns card. */
export const Column = Node.create({
  name: COLUMN_NODE,
  content: 'block+',
  defining: true,
  isolating: true,

  parseHTML() {
    return [{ tag: 'column' }, { tag: 'div[data-column]' }];
  },

  renderHTML() {
    return ['div', { 'data-column': 'true', class: 'card-column' }, 0];
  },

  markdownTokenName: columnDirective.markdownTokenName,
  markdownTokenizer: columnDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = columnDirective.tokenFor(token, helpers);

    return helpers.createNode(COLUMN_NODE, {}, withParagraph(parsed.content));
  },

  renderMarkdown: (node, helpers) => {
    const body = helpers.renderChildren(node.content ?? [], '\n\n');
    const fence = Math.max(3, longestFence(body) + 1);

    return renderContainerDirective(COLUMN_NODE, {}, body, fence);
  },
});

export const Columns = Node.create<ColumnsOptions>({
  name: NODE_NAME,
  group: 'columnsBlock',
  content: 'column+',
  defining: true,
  isolating: true,
  draggable: true,

  addOptions() {
    return { siteId: '' };
  },

  addAttributes() {
    return {
      count: { default: DEFAULT_COUNT },
      tablet: { default: 2 },
      mobile: { default: 1 },
      gap: { default: 'md' },
      padding: { default: 'none' },
      margin: { default: 'md' },
      bg: { default: null },
      width: { default: DEFAULT_FIGURE_WIDTH },
    };
  },

  parseHTML() {
    const legacyAttrs = (element: HTMLElement) => {
      const columnElements = Array.from(element.children).filter(
        (child) =>
          child.tagName.toLowerCase() === 'column' || child.hasAttribute('data-column'),
      );
      // Legacy CSS only ever drew up to four columns; fold anything past twelve
      // into the twelfth like the directive path does before the parser reads
      // the children.
      const merged = mergeOverflowColumns(columnElements, (into, extra) => {
        // The legacy columns hold markdown text directly, so keep each dropped
        // column as its own paragraph instead of gluing its text to the end of
        // the previous one.
        const paragraph = element.ownerDocument.createElement('p');

        while (extra.firstChild) {
          paragraph.appendChild(extra.firstChild);
        }

        into.appendChild(paragraph);
        extra.remove();
        return into;
      });

      return normalizeColumns({ count: merged.length || undefined });
    };

    return [
      { tag: 'div[data-columns]' },
      { tag: 'column_group', getAttrs: legacyAttrs },
      { tag: 'div[data-column-group]', getAttrs: legacyAttrs },
    ];
  },

  renderHTML() {
    return ['div', { 'data-columns': 'true' }, 0];
  },

  markdownTokenName: columnsDirective.markdownTokenName,
  markdownTokenizer: columnsDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = readColumnsToken(token, helpers);

    return helpers.createNode(NODE_NAME, parsed.attrs, parsed.content);
  },

  renderMarkdown: (node, helpers) => {
    const children = node.content ?? [];
    const body = helpers.renderChildren(children, '\n');
    const settings = normalizeColumns({ ...(node.attrs ?? {}), count: children.length });
    const fence = Math.max(4, longestFence(body) + 1);

    return renderContainerDirective(NODE_NAME, columnsAttrs(settings), body, fence);
  },

  addNodeView() {
    // Show the card chrome while the cursor is inside the card, not only for a
    // node selection: a content card is edited by typing into it.
    return ReactNodeViewRenderer(ColumnsNodeView, { selectedOnTextSelection: true });
  },
});
