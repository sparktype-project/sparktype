import {
  DEFAULT_CALLOUT_COLOR,
  DEFAULT_CALLOUT_EMOJI,
  NO_CALLOUT_EMOJI,
  resolveCalloutColor,
} from '@/components/editor/tiptap/cards/constants';
import type { CardHandler } from '../cardDirectives';
import type { MdastDirectiveNode } from '../render.types';

/** Minimal mdast shape this handler builds. */
interface DirectiveChild {
  type: string;
  value?: string;
  children?: DirectiveChild[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

function readAttr(node: MdastDirectiveNode, name: string): string | undefined {
  const value = node.attributes?.[name];

  if (value === undefined) {
    return undefined;
  }

  return value === null ? '' : String(value);
}

/** A text node wrapped in an element, used for the emoji span and the body wrapper. */
function element(hName: string, className: string[], children: DirectiveChild[] = []) {
  return {
    type: 'paragraph',
    data: { hName, hProperties: { className } },
    children,
  } satisfies DirectiveChild;
}

/**
 * Renders a `:::callout` directive as:
 *
 * ```html
 * <div class="sparktype-callout sparktype-color--blue">
 *   <span class="sparktype-callout__emoji">💡</span>
 *   <div class="sparktype-callout__body"><p>...</p></div>
 * </div>
 * ```
 *
 * Colours are class names only, so the theme and site palette own the values
 * and no inline style is emitted. An unknown name simply has no matching rule,
 * so the card keeps its default styling.
 */
const calloutHandler: CardHandler = (node) => {
  const color = resolveCalloutColor(readAttr(node, 'color'), DEFAULT_CALLOUT_COLOR);
  const rawEmoji = readAttr(node, 'emoji');
  const emoji =
    rawEmoji === undefined
      ? DEFAULT_CALLOUT_EMOJI
      : rawEmoji === '' || rawEmoji === NO_CALLOUT_EMOJI
        ? ''
        : rawEmoji;

  const body = (node.children ?? []) as DirectiveChild[];

  node.children = [
    ...(emoji ? [element('span', ['sparktype-callout__emoji'], [{ type: 'text', value: emoji }])] : []),
    element('div', ['sparktype-callout__body'], body),
  ];

  node.data = {
    hName: 'div',
    hProperties: {
      className: ['sparktype-callout', `sparktype-color--${color}`],
    },
  };
};


export { calloutHandler };
