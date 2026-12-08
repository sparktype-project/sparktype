import type { CardHandler } from '../cardDirectives';
import {
  COLUMNS_INNER_CLASS,
  COLUMNS_MAX,
  COLUMNS_MIN,
  COLUMN_CLASS,
  columnsClassNames,
  mergeOverflowColumns,
  normalizeColumns,
} from '../columnsContract';

/**
 * Render `::::columns` as a CSS grid of `div.sparktype-column` children.
 *
 * ```html
 * <div class="sparktype-columns sparktype-columns--cols-6 … sparktype-color--blue">
 *   <div class="sparktype-column">…</div>
 *   …
 * </div>
 * ```
 *
 * Column children are authoritative: the number of `:::column` directives
 * decides the grid count, whatever `count` says. Anything past the twelfth
 * column is folded into the twelfth so the block never renders more than
 * `COLUMNS_MAX` columns. A `width="full"` block adds
 * `.sparktype-columns__inner`, which spans the full-width band while keeping
 * the content at the wide measure.
 *
 * Only class names are emitted: the theme owns spacing, counts and colour.
 */

interface DirectiveChild {
  type: string;
  name?: string;
  value?: string;
  children?: DirectiveChild[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

function isColumnDirective(node: DirectiveChild): boolean {
  return node.type === 'containerDirective' && node.name === 'column';
}

/** Append blocks to the end of a column without mutating the original node. */
function appendChildren(column: DirectiveChild, children: DirectiveChild[]): DirectiveChild {
  return {
    ...column,
    children: [...(column.children ?? []), ...children],
  };
}

/** Fold a dropped column's blocks onto the end of the last kept column. */
function mergeColumnContent(into: DirectiveChild, extra: DirectiveChild): DirectiveChild {
  return appendChildren(into, extra.children ?? []);
}

function innerWrapper(columns: DirectiveChild[]): DirectiveChild {
  return {
    type: 'paragraph',
    data: { hName: 'div', hProperties: { className: [COLUMNS_INNER_CLASS] } },
    children: columns,
  };
}

function clampCount(value: number): number {
  return Math.min(COLUMNS_MAX, Math.max(COLUMNS_MIN, value));
}

export const columnsHandler: CardHandler = (node) => {
  const attributes = (node.attributes ?? {}) as Record<string, unknown>;
  const settings = normalizeColumns(attributes);
  const children = Array.isArray(node.children) ? (node.children as DirectiveChild[]) : [];
  const columns = mergeOverflowColumns(children.filter(isColumnDirective), mergeColumnContent);
  const count = clampCount(columns.length);

  const resolved = {
    ...settings,
    count,
    tablet: Math.min(settings.tablet, count),
    mobile: Math.min(settings.mobile, count),
  };

  node.data = {
    hName: 'div',
    hProperties: { className: columnsClassNames(resolved) },
  };

  // A columns block with no `:::column` children is malformed; leave its body
  // untouched so nested content is never swallowed.
  if (columns.length === 0) {
    return;
  }

  // Blocks written directly inside the columns block (before, between or after
  // the columns) must not be lost: append them to the last column in order.
  const looseChildren = children.filter((child) => !isColumnDirective(child));

  if (looseChildren.length > 0) {
    const lastIndex = columns.length - 1;
    columns[lastIndex] = appendChildren(columns[lastIndex], looseChildren);
  }

  node.children = resolved.width === 'full' ? [innerWrapper(columns)] : columns;
};

/** Each `:::column` inside a columns block is one grid cell. */
export const columnHandler: CardHandler = (node) => {
  node.data = {
    hName: 'div',
    hProperties: { className: [COLUMN_CLASS] },
  };
};
