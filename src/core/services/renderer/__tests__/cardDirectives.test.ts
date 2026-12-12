import { describe, expect, test, vi } from 'vitest';
import { remark } from 'remark';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import type { ImageService, LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import {
  registerCardHandler,
  remarkSparktypeCards,
  type CardHandler,
} from '../cardDirectives';
import { CARD_RENDER_HANDLERS } from '../cardHandlers';
import { renderMarkdownToHtml } from '../markdownPipeline';

/** Same chain the render pipeline uses for directives, minus the site-specific stages. */
async function renderDirectives(markdown: string): Promise<string> {
  const result = await remark()
    .use(remarkDirective)
    .use(remarkSparktypeCards)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return String(result).trim();
}

const calloutHandler: CardHandler = (node) => {
  const color = String(node.attributes?.color ?? 'green');

  node.data = {
    hName: 'div',
    hProperties: {
      className: ['sparktype-callout', `sparktype-callout--${color}`],
    },
  };
};

interface DirectiveTreeNode {
  type: string;
  name?: string;
  attributes?: Record<string, unknown>;
  children?: DirectiveTreeNode[];
}

function findDirective(node: DirectiveTreeNode): DirectiveTreeNode | undefined {
  if (node.type === 'containerDirective' || node.type === 'leafDirective') {
    return node;
  }

  for (const child of node.children ?? []) {
    const found = findDirective(child);

    if (found) {
      return found;
    }
  }

  return undefined;
}

/** Parse exactly as the pipeline does (`remark().use(remarkDirective)`) and read the directive's attributes. */
function directiveAttributes(markdown: string): Record<string, unknown> | undefined {
  const tree = remark().use(remarkDirective).parse(markdown) as unknown as DirectiveTreeNode;

  return findDirective(tree)?.attributes;
}

describe('remarkSparktypeCards', () => {
  test('a registered handler turns a container directive into a sparktype element', async () => {
    registerCardHandler('callout', calloutHandler);

    const html = await renderDirectives(':::callout{color="blue"}\nhi\n:::');

    expect(html).toBe(
      '<div class="sparktype-callout sparktype-callout--blue"><p>hi</p></div>',
    );
  });

  test('a registered handler also applies to leaf directives', async () => {
    registerCardHandler('badge', (node) => {
      node.data = {
        hName: 'span',
        hProperties: { className: ['sparktype-badge'] },
      };
    });

    const html = await renderDirectives('::badge{color="red"}');

    expect(html).toBe('<span class="sparktype-badge"></span>');
  });

  test('an unknown directive passes through unchanged', async () => {
    registerCardHandler('callout', calloutHandler);

    const html = await renderDirectives(':::something_else\ntext\n:::');

    expect(html).toBe('<div><p>text</p></div>');
    expect(html).not.toContain('sparktype');
  });

  test('collection_view is left untouched for the existing pipeline code', async () => {
    const handler = vi.fn<CardHandler>((node) => {
      node.data = { hName: 'aside' };
    });
    registerCardHandler('collection_view', handler);

    const html = await renderDirectives('::collection_view{collection="posts"}');

    expect(handler).not.toHaveBeenCalled();
    expect(html).toBe('<div></div>');
    expect(html).not.toContain('sparktype');
  });

  test('handlers run for directives nested inside other directives', async () => {
    registerCardHandler('callout', calloutHandler);

    const html = await renderDirectives('::::columns\n:::callout{color="red"}\nnested\n:::\n::::');

    expect(html).toContain('<div class="sparktype-callout sparktype-callout--red"><p>nested</p></div>');
  });

  test('the gallery handler emits the width modifier class', async () => {
    const html = await renderDirectives(':::gallery{width="full"}\n![One](bcc-1)\n:::');

    expect(html).toContain('class="sparktype-gallery sparktype-gallery--full"');
  });

  test('a regular gallery emits no width modifier class', async () => {
    const html = await renderDirectives(':::gallery\n![One](bcc-1)\n:::');

    expect(html).toContain('class="sparktype-gallery"');
    expect(html).not.toContain('sparktype-gallery--');
  });

  test('escaping check: remark-directive rejects backslash-escaped quotes but decodes &quot;', () => {
    // Recorded on micromark-extension-directive 4 / remark-directive 4:
    // - `title="He said \"hi\""` is not a directive at all. The quoted value ends at the
    //   backslash-escaped quote, the attribute grammar fails, and the block stays a paragraph.
    // - `title="He said &quot;hi&quot;"` parses and mdast-util-directive decodes the entities
    //   with parseEntities, giving `He said "hi"`.
    // So serializers must emit character references, not backslash escapes, for quotes.
    expect(directiveAttributes(':::callout{title="He said \\"hi\\""}\ntext\n:::')).toBeUndefined();

    expect(directiveAttributes(':::callout{title="He said &quot;hi&quot;"}\ntext\n:::')).toEqual({
      title: 'He said "hi"',
    });
  });

  test('the plugin is synchronous, as the viewer calls processSync', () => {
    registerCardHandler('callout', calloutHandler);

    const html = String(
      remark()
        .use(remarkDirective)
        .use(remarkSparktypeCards)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeStringify, { allowDangerousHtml: true })
        .processSync(':::callout{color="blue"}\nhi\n:::'),
    ).trim();

    expect(html).toBe(
      '<div class="sparktype-callout sparktype-callout--blue"><p>hi</p></div>',
    );
  });

  test('a card handler receives entity-decoded attribute values', async () => {
    const seen: Array<Record<string, unknown> | undefined> = [];
    registerCardHandler('capture', (node) => {
      seen.push(node.attributes);
    });

    await renderDirectives(':::capture{title="He said &quot;hi&quot;"}\ntext\n:::');

    expect(seen).toEqual([{ title: 'He said "hi"' }]);
  });

  test('the real callout handler emits the generic palette class for any slug', async () => {
    registerCardHandler('callout', CARD_RENDER_HANDLERS.callout);

    const html = await renderDirectives(':::callout{color="brand"}\nhi\n:::');

    expect(html).toContain('sparktype-color--brand');
    expect(html).not.toContain('sparktype-callout--brand');
  });

  test('the real callout handler still emits blue and the default colour class', async () => {
    registerCardHandler('callout', CARD_RENDER_HANDLERS.callout);

    expect(await renderDirectives(':::callout{color="blue"}\nhi\n:::')).toContain(
      'sparktype-color--blue',
    );
    expect(await renderDirectives(':::callout\nhi\n:::')).toContain('sparktype-color--green');
  });
});

describe('markdown pipeline wiring', () => {
  function pipelineInput(markdownContent: string) {
    return {
      markdownContent,
      siteData: { siteId: 'site-1', manifest: {} } as unknown as LocalSiteData,
      contentFile: { path: 'index.md' } as unknown as ParsedMarkdownFile,
      imageService: { id: 'local' } as unknown as ImageService,
      options: { siteRootPath: '/', isExport: false },
    };
  }

  test('the real pipeline renders a registered card directive', async () => {
    registerCardHandler('callout', calloutHandler);

    const html = await renderMarkdownToHtml(
      pipelineInput(':::callout{color="blue"}\nhi\n:::'),
    );

    expect(html.trim()).toBe(
      '<div class="sparktype-callout sparktype-callout--blue"><p>hi</p></div>',
    );
  });

  test('the real pipeline still turns collection_view into its placeholder', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput('::collection_view{collection="posts" layout="list-view"}'),
    );

    expect(html).toContain('data-collection-directive="true"');
    expect(html).toContain('data-collection="posts"');
    expect(html).not.toContain('sparktype');
  });
});
