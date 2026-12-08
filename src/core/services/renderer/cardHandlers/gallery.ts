import type { MdastDirectiveNode } from '../render.types';
import { DEFAULT_FIGURE_WIDTH, normalizeFigureWidth } from '../figureContract';
import { galleryRows } from '../galleryRows';

/**
 * Render handler for `:::gallery`.
 *
 * The body is a list of markdown images, one per line, with an optional trailing
 * caption line. Images stay mdast `image` nodes and are only regrouped into row
 * wrappers, so the pipeline's image URL rewriting still reaches them.
 *
 * Output:
 *
 * ```html
 * <div class="sparktype-gallery">
 *   <div class="sparktype-gallery-row"><img ...><img ...><img ...></div>
 *   <p class="sparktype-gallery__caption">…</p>
 * </div>
 * ```
 */

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string | null;
  title?: string | null;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

/** Leaf nodes (text and images) in document order. */
function contentLeaves(node: MdastNode): MdastNode[] {
  const leaves: MdastNode[] = [];

  for (const child of node.children ?? []) {
    if (child.type === 'text' || child.type === 'image') {
      leaves.push(child);
      continue;
    }

    leaves.push(...contentLeaves(child));
  }

  return leaves;
}

export function galleryHandler(node: MdastDirectiveNode): void {
  const tree = node as unknown as MdastNode;
  const leaves = contentLeaves(tree);
  const images = leaves.filter((leaf) => leaf.type === 'image');
  const lastImageIndex = leaves.map((leaf) => leaf.type).lastIndexOf('image');
  const caption =
    lastImageIndex === -1
      ? ''
      : leaves
          .slice(lastImageIndex + 1)
          .filter((leaf) => leaf.type === 'text')
          .map((leaf) => leaf.value ?? '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

  const children: MdastNode[] = [];
  let offset = 0;

  for (const rowCount of galleryRows(images.length)) {
    children.push({
      type: 'paragraph',
      data: {
        hName: 'div',
        hProperties: { className: ['sparktype-gallery-row'] },
      },
      children: images.slice(offset, offset + rowCount),
    });
    offset += rowCount;
  }

  if (caption !== '') {
    children.push({
      type: 'paragraph',
      data: {
        hName: 'p',
        hProperties: { className: ['sparktype-gallery__caption'] },
      },
      children: [{ type: 'text', value: caption }],
    });
  }

  tree.children = children;

  const width = normalizeFigureWidth(node.attributes?.width);
  const className = ['sparktype-gallery'];

  if (width !== DEFAULT_FIGURE_WIDTH) {
    className.push(`sparktype-gallery--${width}`);
  }

  node.data = {
    hName: 'div',
    hProperties: { className },
  };
}
