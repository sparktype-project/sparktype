import { afterEach, describe, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, Node } from '@tiptap/core';
import type { ReactNodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import { remark } from 'remark';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import type { ImageService, LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { sanitizeHtml } from '@/core/services/renderer/sanitize';
import { renderMarkdownToHtml } from '@/core/services/renderer/markdownPipeline';
import { remarkSparktypeCards } from '@/core/services/renderer/cardDirectives';
// Side-effect import: registers the callout render handler, exactly as the pipeline does.
import '@/core/services/renderer/cardHandlers/callout';
import { CalloutNodeView } from '../Callout';
import { createContainerDirective, renderContainerDirective } from '../directives';
import { BUILT_IN_PALETTE } from '@/core/services/palette.service';
import { CALLOUT_COLORS, DEFAULT_CALLOUT_COLOR, DEFAULT_CALLOUT_EMOJI } from '../constants';
import { getCardExtensions } from '../index';

/** Throwaway outer container, so the nesting test uses a longer fence than the callout's. */
const columnsDirective = createContainerDirective('columns');

const TestColumns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return { fence: { default: 4 } };
  },

  parseHTML() {
    return [{ tag: 'div[data-columns]' }];
  },

  renderHTML() {
    return ['div', { 'data-columns': 'true' }, 0];
  },

  markdownTokenName: columnsDirective.markdownTokenName,
  markdownTokenizer: columnsDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = columnsDirective.tokenFor(token, helpers);
    return helpers.createNode('columns', { fence: parsed.fence }, parsed.content);
  },

  renderMarkdown: (node, helpers) => {
    const attrs = node.attrs ?? {};
    const fence = Number(attrs.fence ?? 4);
    return renderContainerDirective(
      'columns',
      {},
      helpers.renderChildren(node.content ?? [], '\n\n'),
      fence,
    );
  },
});

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      TestColumns,
      ...getCardExtensions({ siteId: 'site-1' }),
    ],
    content: markdown,
    contentType: 'markdown',
  });

  editors.push(editor);
  return editor;
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
  marks?: Array<{ type: string }>;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

/** Same directive chain the render pipeline uses, minus site-specific stages. */
async function renderDirectives(markdown: string): Promise<string> {
  const result = await remark()
    .use(remarkDirective)
    .use(remarkSparktypeCards)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return String(result).trim();
}

function pipelineInput(markdownContent: string) {
  return {
    markdownContent,
    siteData: { siteId: 'site-1', manifest: {} } as unknown as LocalSiteData,
    contentFile: { path: 'index.md' } as unknown as ParsedMarkdownFile,
    imageService: { id: 'local' } as unknown as ImageService,
    options: { siteRootPath: '/', isExport: false },
  };
}

describe('callout card', () => {
  test('a default callout serializes to a bare directive and keeps its defaults', () => {
    const source = ':::callout\nText\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.type).toBe('callout');
    expect(node?.attrs).toMatchObject({
      color: DEFAULT_CALLOUT_COLOR,
      emoji: DEFAULT_CALLOUT_EMOJI,
    });
    expect(editor.getMarkdown()).toBe(source);
  });

  test('the colour list is derived from the built-in palette', () => {
    expect(CALLOUT_COLORS).toEqual(BUILT_IN_PALETTE.map((color) => color.name));
  });

  test('each callout colour round-trips and the default is omitted', () => {
    for (const color of CALLOUT_COLORS) {
      const source =
        color === DEFAULT_CALLOUT_COLOR
          ? ':::callout\nText\n:::'
          : `:::callout{color="${color}"}\nText\n:::`;
      const editor = createEditor(source);
      const node = blocks(editor)[0];

      expect(node?.attrs?.color).toBe(color);
      expect(editor.getMarkdown()).toBe(source);
    }
  });

  test('turning the emoji off round-trips as no emoji', () => {
    const source = ':::callout{emoji="none"}\nText\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.attrs?.emoji).toBe('');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('a legacy empty emoji attribute also reads as no emoji', () => {
    const editor = createEditor(':::callout{emoji=""}\nText\n:::');

    expect(blocks(editor)[0]?.attrs?.emoji).toBe('');
  });

  test('a custom emoji round-trips', () => {
    const source = ':::callout{color="yellow" emoji="🎉"}\nParty time\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.emoji).toBe('🎉');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('an empty callout keeps its directive', () => {
    const source = ':::callout\n\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.type).toBe('callout');
    expect(editor.getMarkdown()).toBe(source);
    expect(createEditor(editor.getMarkdown()).getJSON().content?.[0]).toMatchObject({
      type: 'callout',
    });
  });

  test('inline bold and links survive', () => {
    const source =
      ':::callout{color="blue"}\nSome **bold** text and a [link](https://example.com/page).\n:::';
    const editor = createEditor(source);
    const paragraph = blocks(editor)[0]?.content?.[0];

    expect(paragraph?.content).toContainEqual({
      type: 'text',
      text: 'bold',
      marks: [{ type: 'bold' }],
    });
    expect(paragraph?.content?.some((child) => child.marks?.some((mark) => mark.type === 'link'))).toBe(
      true,
    );
    expect(editor.getMarkdown()).toBe(source);
  });

  test('a callout nested in a longer-fenced container round-trips', () => {
    const source = '::::columns\n:::callout\nNested\n:::\n::::';
    const editor = createEditor(source);
    const outer = blocks(editor)[0];

    expect(outer?.type).toBe('columns');
    expect(outer?.attrs?.fence).toBe(4);
    expect(outer?.content?.[0]?.type).toBe('callout');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('the renderer emits the callout classes and no inline style', async () => {
    const html = await renderDirectives(':::callout{color="blue"}\n**hi**\n:::');

    expect(html).toBe(
      '<div class="sparktype-callout sparktype-color--blue"><span class="sparktype-callout__emoji">💡</span><div class="sparktype-callout__body"><p><strong>hi</strong></p></div></div>',
    );
    expect(html).not.toContain('style=');
  });

  test('the renderer omits the emoji span when the emoji is off', async () => {
    const html = await renderDirectives(':::callout{emoji="none"}\nQuiet\n:::');

    expect(html).toBe(
      '<div class="sparktype-callout sparktype-color--green"><div class="sparktype-callout__body"><p>Quiet</p></div></div>',
    );
  });

  test('a custom palette colour renders its own generic class', async () => {
    const html = await renderDirectives(':::callout{color="brand"}\nText\n:::');

    expect(html).toContain('sparktype-color--brand');
    expect(html).not.toContain('sparktype-callout--brand');
  });

  test('a callout with no colour renders the default palette class', async () => {
    const html = await renderDirectives(':::callout\nText\n:::');

    expect(html).toContain('sparktype-color--green');
  });

  test('an unknown colour keeps its class so CSS can fall back to default styling', async () => {
    const html = await renderDirectives(':::callout{color="chartreuse"}\nText\n:::');

    expect(html).toContain('sparktype-color--chartreuse');
  });

  test.each(['../x', 'Brand Blue'])(
    'an invalid colour %s falls back to the default class',
    async (color) => {
      const html = await renderDirectives(`:::callout{color="${color}"}\nText\n:::`);

      expect(html).toContain('sparktype-color--green');
      expect(html).not.toContain(color);
    },
  );

  test('the sanitised pipeline output keeps the callout classes and drops no content', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(':::callout{color="pink"}\nKeep **this**\n:::'),
    );
    const safe = sanitizeHtml(html);

    expect(safe).toContain('sparktype-color--pink');
    expect(safe).toContain('sparktype-callout__body');
    expect(safe).toContain('<strong>this</strong>');
    expect(safe).not.toContain('style=');
  });
});

/** Render the node view directly, as CardView.test.tsx does, with just the props it reads. */
function renderCalloutNode(attrs: Record<string, unknown>, selected = true) {
  const updateAttributes = vi.fn();

  const props = {
    node: { attrs },
    updateAttributes,
    selected,
    extension: { options: { siteId: 'site-1' } },
  } as unknown as ReactNodeViewProps<HTMLDivElement>;

  const view = render(createElement(CalloutNodeView, props));

  return { ...view, updateAttributes };
}

describe('callout node view', () => {
  test('colours are classes in content and palette values in the editor', () => {
    const { container, updateAttributes } = renderCalloutNode({ color: 'blue', emoji: '💡' });
    const card = container.querySelector('.sparktype-callout') as HTMLElement;

    expect(card.className).toContain('sparktype-color--blue');
    expect(card.style.getPropertyValue('--callout-editor-bg')).toBe('#e8f1fd');
    expect(card.style.getPropertyValue('--callout-editor-fg')).toBe('#123a63');
    expect(card.style.backgroundColor).toBe('');
    expect(container.querySelector('.sparktype-callout__emoji')?.textContent).toBe('💡');
    expect(updateAttributes).not.toHaveBeenCalled();
  });

  test('unknown colours keep their class so CSS owns the fallback', () => {
    const { container } = renderCalloutNode({ color: 'chartreuse', emoji: '💡' });
    const card = container.querySelector('.sparktype-callout');

    expect(card?.className).toContain('sparktype-color--chartreuse');
    expect(card?.className).not.toContain('sparktype-color--green');
    expect(card).not.toHaveAttribute('style');
  });

  test('a colour swatch updates the node attributes', async () => {
    const user = userEvent.setup();
    const { updateAttributes } = renderCalloutNode({ color: 'green', emoji: '💡' });

    await user.click(screen.getByRole('button', { name: 'Background: Purple' }));

    expect(updateAttributes).toHaveBeenCalledWith({ color: 'purple' });
  });

  test('the emoji picker sets and clears the emoji', async () => {
    const user = userEvent.setup();
    const { updateAttributes } = renderCalloutNode({ color: 'green', emoji: '💡' });

    await user.click(screen.getByRole('button', { name: 'Choose callout emoji' }));
    await user.click(screen.getByRole('button', { name: 'Use 🎉 as the callout emoji' }));
    expect(updateAttributes).toHaveBeenCalledWith({ emoji: '🎉' });

    await user.click(screen.getByRole('button', { name: 'Choose callout emoji' }));
    await user.click(screen.getByRole('button', { name: 'Use no callout emoji' }));
    expect(updateAttributes).toHaveBeenCalledWith({ emoji: '' });
  });

  test('a card with no emoji renders no emoji span', () => {
    const { container } = renderCalloutNode({ color: 'green', emoji: '' });

    expect(container.querySelector('.sparktype-callout__emoji')).toBeNull();
  });
});

describe('callout selection', () => {
  test('putting the cursor inside the callout shows the card chrome', async () => {
    const { EditorContent, useEditor, EditorContext } = await import('@tiptap/react');
    let current: Editor | null = null;

    function Harness() {
      const editor = useEditor({
        extensions: [
          StarterKit.configure({ codeBlock: false, link: false, underline: false }),
          Markdown,
          Link,
          ...getCardExtensions(),
        ],
        content: ':::callout\nBody text\n:::',
        contentType: 'markdown',
        immediatelyRender: true,
      });
      current = editor;

      return editor
        ? createElement(EditorContext.Provider, { value: { editor } }, createElement(EditorContent, { editor }))
        : null;
    }

    render(createElement(Harness));

    await waitFor(() => {
      expect(document.querySelector('.sparktype-callout')).not.toBeNull();
    });

    expect(current).not.toBeNull();
    let calloutPos = -1;
    current!.state.doc.forEach((node, offset) => {
      if (node.type.name === 'callout') {
        calloutPos = offset;
      }
    });
    expect(calloutPos).toBeGreaterThanOrEqual(0);

    // A text selection inside the card (not a node selection) is enough to edit it.
    current!.commands.setTextSelection(calloutPos + 2);

    await waitFor(() => {
      expect(screen.getByRole('toolbar', { name: 'Callout tools' })).toBeInTheDocument();
    });
    expect(screen.getByRole('region', { name: 'Callout settings' })).toBeInTheDocument();
  });
});
