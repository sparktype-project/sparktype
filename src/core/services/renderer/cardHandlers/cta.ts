import {
  DEFAULT_CTA_COLOR,
  resolveCalloutColor,
} from '@/components/editor/tiptap/cards/constants';
import type { CardHandler } from '../cardDirectives';
import type { MdastDirectiveNode } from '../render.types';

/** Minimal mdast shape this handler builds. */
interface DirectiveChild {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  children?: DirectiveChild[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const SITE_PATH_PREFIXES = ['/', '#', './', '../'];

/**
 * True for hrefs a CTA may use: http, https, mailto, or a relative/site path.
 * Rejects active content such as `javascript:`, `data:` and `vbscript:`, and
 * any other scheme. Shared by the settings field and the render handler so the
 * editor and the published site agree.
 */
export function isValidCtaHref(value: string): boolean {
  const trimmed = value.trim();

  if (trimmed === '') {
    return false;
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    try {
      return SAFE_PROTOCOLS.has(new URL(trimmed).protocol);
    } catch {
      return false;
    }
  }

  return SITE_PATH_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/** Return the href when it is safe, otherwise an empty string. */
export function sanitizeCtaHref(value: string): string {
  const trimmed = value.trim();

  return isValidCtaHref(trimmed) ? trimmed : '';
}

function readAttr(node: MdastDirectiveNode, name: string): string | undefined {
  const value = node.attributes?.[name];

  if (value === undefined) {
    return undefined;
  }

  return value === null ? '' : String(value);
}

function element(hName: string, className: string[], children: DirectiveChild[] = []) {
  return {
    type: 'paragraph',
    data: { hName, hProperties: { className } },
    children,
  } satisfies DirectiveChild;
}

/**
 * Renders a `:::cta` directive as:
 *
 * ```html
 * <div class="sparktype-cta sparktype-cta--immersive sparktype-cta--align-left sparktype-color--grey">
 *   <img class="sparktype-cta__image" ...>
 *   <div class="sparktype-cta__body"><p>...</p></div>
 *   <a class="sparktype-cta__button sparktype-cta__button--accent" href="/signup">Get started</a>
 * </div>
 * ```
 *
 * The button is a link only when the href is safe; otherwise it degrades to a
 * non-link span. An external target always carries `rel="noopener noreferrer"`.
 * The background is a generic palette class, so themes and site palettes own
 * the actual colour values.
 */
const ctaHandler: CardHandler = (node) => {
  const layout = readAttr(node, 'layout') === 'minimal' ? 'minimal' : 'immersive';
  const align = readAttr(node, 'align') === 'center' ? 'center' : 'left';
  const color = resolveCalloutColor(readAttr(node, 'color'), DEFAULT_CTA_COLOR);
  const button = readAttr(node, 'button') ?? '';
  const href = sanitizeCtaHref(readAttr(node, 'href') ?? '');
  const target = readAttr(node, 'target') === '_blank' ? '_blank' : null;
  const image = readAttr(node, 'image') ?? '';
  const rawButtonColor = readAttr(node, 'buttoncolor');
  const buttonColor =
    rawButtonColor === 'dark' || rawButtonColor === 'light' ? rawButtonColor : 'accent';

  const body = (node.children ?? []) as DirectiveChild[];
  const children: DirectiveChild[] = [];

  if (image) {
    children.push({
      type: 'image',
      url: image,
      alt: '',
      data: { hProperties: { className: ['sparktype-cta__image'] } },
    });
  }

  children.push(element('div', ['sparktype-cta__body'], body));

  if (button) {
    const buttonClasses = ['sparktype-cta__button', `sparktype-cta__button--${buttonColor}`];

    if (href) {
      children.push({
        type: 'paragraph',
        data: {
          hName: 'a',
          hProperties: {
            className: buttonClasses,
            href,
            ...(target === '_blank' ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
          },
        },
        children: [{ type: 'text', value: button }],
      });
    } else {
      children.push(element('span', buttonClasses, [{ type: 'text', value: button }]));
    }
  }

  node.children = children;
  node.data = {
    hName: 'div',
    hProperties: {
      className: [
        'sparktype-cta',
        `sparktype-cta--${layout}`,
        `sparktype-cta--align-${align}`,
        `sparktype-color--${color}`,
      ],
    },
  };
};


export { ctaHandler };
