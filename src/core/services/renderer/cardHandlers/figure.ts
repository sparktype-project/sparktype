import type { CardHandler } from '../cardDirectives';
import { figureClassNames, normalizeFigureWidth, sanitizeFigureHref } from '../figureContract';
import type { MdastDirectiveNode } from '../render.types';

/**
 * Render `:::figure{width href}` as `<figure class="sparktype-figure">`.
 *
 * The media node inside stays an mdast node (an image, an MDX video/iframe, or
 * an HTML node), so the pipeline's later image-URL rewriting still sees images
 * inside a figure. The caption is the text that follows the media: for an image
 * it is the rest of the image's paragraph, for a video or embed it is the next
 * paragraph. It becomes a `<figcaption>`.
 *
 * Unsafe links are dropped rather than emitted, so `javascript:` and `data:`
 * cannot reach the page even in hand-edited markdown.
 */

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string | null;
  name?: string;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

const MEDIA_TAG_PATTERN = /^<\/?(?:img|video|audio|iframe|source|picture)\b/i;

const FLOW_MEDIA_ELEMENTS = new Set(['img', 'video', 'audio', 'iframe', 'source', 'picture']);

const CLOSING_MEDIA_ELEMENT_PATTERN = /^<(video|audio|iframe)\b[\s\S]*?<\/\1>/i;

function isHtmlMediaTag(node: MdastNode): boolean {
  return node.type === 'html' && MEDIA_TAG_PATTERN.test((node.value ?? '').trim());
}

/** An inline node that is part of the figure's media, not its caption. */
function isInlineMedia(node: MdastNode): boolean {
  if (node.type === 'image' || node.type === 'imageReference') {
    return true;
  }

  if (isHtmlMediaTag(node)) {
    return true;
  }

  if (node.type === 'link') {
    return (node.children ?? []).some(isInlineMedia);
  }

  return false;
}

function isFlowMedia(node: MdastNode): boolean {
  if (node.type === 'mdxJsxFlowElement') {
    return typeof node.name === 'string' && FLOW_MEDIA_ELEMENTS.has(node.name);
  }

  return isHtmlMediaTag(node);
}

/** Flatten inline nodes to their text, dropping marks and formatting. */
function flattenText(nodes: MdastNode[]): string {
  return nodes
    .map((node) => {
      if (typeof node.value === 'string') {
        return node.value;
      }

      return node.children ? flattenText(node.children) : '';
    })
    .join('');
}

/**
 * The viewer's remark chain has no `remark-mdx`, so an iframe can arrive as one
 * raw HTML node with the caption text after it. Split the element from that
 * text; anything else is left whole.
 */
function splitHtmlMedia(node: MdastNode): { media: MdastNode[]; caption: string | null } {
  const value = (node.value ?? '').trim();
  const match = CLOSING_MEDIA_ELEMENT_PATTERN.exec(value);

  if (!match) {
    return { media: [node], caption: null };
  }

  const caption = value.slice(match[0].length).trim();

  return {
    media: [{ ...node, value: match[0] }],
    caption: caption === '' ? null : caption,
  };
}

export const figureHandler: CardHandler = (node: MdastDirectiveNode) => {
  const attributes = node.attributes ?? {};
  const width = normalizeFigureWidth(attributes.width);
  const href = sanitizeFigureHref(attributes.href);
  const children = Array.isArray(node.children) ? (node.children as MdastNode[]) : [];

  const media: MdastNode[] = [];
  const extra: MdastNode[] = [];
  const captionParts: string[] = [];

  children.forEach((child, index) => {
    if (child.type === 'paragraph' && Array.isArray(child.children)) {
      const inline = child.children;

      if (inline.some(isInlineMedia)) {
        const caption: MdastNode[] = [];

        for (const item of inline) {
          if (isInlineMedia(item)) {
            media.push(item);
          } else {
            caption.push(item);
          }
        }

        const text = flattenText(caption).trim();

        if (text !== '') {
          captionParts.push(text);
        }

        return;
      }

      const text = flattenText(inline).trim();
      const isLastChild = index === children.length - 1;

      if (text !== '' && isLastChild) {
        captionParts.push(text);
        return;
      }

      extra.push(child);
      return;
    }

    if (child.type === 'html') {
      const split = splitHtmlMedia(child);
      media.push(...split.media);

      if (split.caption) {
        captionParts.push(split.caption);
      }

      return;
    }

    if (isFlowMedia(child)) {
      media.push(child);
      return;
    }

    extra.push(child);
  });

  node.data = {
    hName: 'figure',
    hProperties: {
      className: figureClassNames(width),
    },
  };

  // No media found: leave the children untouched so nothing is swallowed.
  if (media.length === 0) {
    return;
  }

  const caption = captionParts.join(' ').trim();
  const rendered: MdastNode[] = [];

  if (href && media.length === 1 && media[0].type === 'image') {
    rendered.push({ type: 'link', url: href, children: [media[0]] });
  } else {
    rendered.push(...media);
  }

  rendered.push(...extra);

  if (caption !== '') {
    rendered.push({
      type: 'paragraph',
      data: { hName: 'figcaption' },
      children: [{ type: 'text', value: caption }],
    });
  }

  node.children = rendered as unknown[];
};
