import { afterEach, describe, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import { EditorContent, EditorContext, useEditor, type ReactNodeViewProps } from '@tiptap/react';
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
// Side-effect import: registers the CTA render handler, exactly as the pipeline does.
import '@/core/services/renderer/cardHandlers/cta';
import { isValidCtaHref } from '@/core/services/renderer/cardHandlers/cta';
import { CallToActionNodeView, CallToActionSettings } from '../CallToAction';
import { getCardExtensions } from '../index';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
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
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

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

describe('CTA card', () => {
  test('all defaults are omitted from the serialized directive', () => {
    const source = ':::cta\nBody text\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.type).toBe('cta');
    expect(node?.attrs).toMatchObject({
      layout: 'immersive',
      align: 'left',
      color: 'grey',
      button: '',
      href: '',
      target: null,
      buttonColor: 'accent',
    });
    expect(editor.getMarkdown()).toBe(source);
  });

  test('a fully configured CTA round-trips', () => {
    const source =
      ':::cta{layout="minimal" align="center" color="blue" button="Get started" href="/signup" target="_blank" buttoncolor="dark"}\nBody text\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.attrs).toMatchObject({
      layout: 'minimal',
      align: 'center',
      color: 'blue',
      button: 'Get started',
      href: '/signup',
      target: '_blank',
      buttonColor: 'dark',
    });
    expect(editor.getMarkdown()).toBe(source);
  });

  test('two body paragraphs survive', () => {
    const source = ':::cta{button="Go" href="/go"}\nFirst paragraph.\n\nSecond paragraph.\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.content?.map((child) => child.type)).toEqual(['paragraph', 'paragraph']);
    expect(editor.getMarkdown()).toBe(source);
  });

  test('emoji and quotes in the button text round-trip', () => {
    const source = ':::cta{button="Start &quot;now&quot; 🚀" href="https://example.com"}\nBody\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.button).toBe('Start "now" 🚀');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('an optional image round-trips', () => {
    const source = ':::cta{button="Go" href="/go" image="assets/images/hero.jpg"}\nBody\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.image).toBe('assets/images/hero.jpg');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('target="_blank" renders rel="noopener noreferrer"', async () => {
    const html = await renderDirectives(
      ':::cta{button="Get started" href="/signup" target="_blank"}\nBody\n:::',
    );

    expect(html).toContain('<a class="sparktype-cta__button sparktype-cta__button--accent"');
    expect(html).toContain('href="/signup"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  test('a same-tab CTA emits no target or rel', async () => {
    const html = await renderDirectives(':::cta{button="Go" href="/go"}\nBody\n:::');

    expect(html).not.toContain('target=');
    expect(html).not.toContain('rel=');
  });

  test('a CTA with button text and no href renders a non-link element', async () => {
    const html = await renderDirectives(':::cta{button="Go"}\nBody\n:::');

    expect(html).toContain('<span class="sparktype-cta__button sparktype-cta__button--accent">Go</span>');
    expect(html).not.toContain('<a class="sparktype-cta__button');
  });

  test('a javascript: href in stored markdown is stripped on render', async () => {
    const html = await renderDirectives(
      ':::cta{button="Go" href="javascript:alert(1)" target="_blank"}\nBody\n:::',
    );

    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('href=');
    expect(html).toContain('<span class="sparktype-cta__button');

    const safe = sanitizeHtml(await renderMarkdownToHtml(
      pipelineInput(':::cta{button="Go" href="javascript:alert(1)"}\nBody\n:::'),
    ));
    expect(safe).not.toContain('javascript:');
    expect(safe).toContain('sparktype-cta__button');
  });

  test('a data: href in stored markdown is stripped on render', async () => {
    const html = await renderDirectives(
      ':::cta{button="Go" href="data:text/html;base64,PHNjcmlwdD4="}\nBody\n:::',
    );

    expect(html).not.toContain('data:');
    expect(html).not.toContain('href=');
  });

  test('layout, alignment and colour are classes', async () => {
    const html = await renderDirectives(
      ':::cta{layout="minimal" align="center" color="yellow" button="Go" href="/go"}\nBody\n:::',
    );

    expect(html).toContain('sparktype-cta--minimal');
    expect(html).toContain('sparktype-cta--align-center');
    expect(html).toContain('sparktype-color--yellow');
    expect(html).not.toContain('style=');
  });

  test('a custom palette colour renders its own generic class', async () => {
    const html = await renderDirectives(':::cta{color="brand" button="Go" href="/go"}\nBody\n:::');

    expect(html).toContain('sparktype-color--brand');
    expect(html).not.toContain('sparktype-cta--brand');
  });

  test('a CTA with no colour renders the default palette class', async () => {
    const html = await renderDirectives(':::cta{button="Go" href="/go"}\nBody\n:::');

    expect(html).toContain('sparktype-color--grey');
  });

  test.each(['../x', 'Brand Blue'])(
    'an invalid colour %s falls back to the default class',
    async (color) => {
      const html = await renderDirectives(
        `:::cta{color="${color}" button="Go" href="/go"}\nBody\n:::`,
      );

      expect(html).toContain('sparktype-color--grey');
      expect(html).not.toContain(color);
    },
  );

  test('the sanitised pipeline output keeps CTA classes and the button', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(':::cta{color="pink" button="Go" href="/go"}\nKeep **this**\n:::'),
    );
    const safe = sanitizeHtml(html);

    expect(safe).toContain('sparktype-color--pink');
    expect(safe).toContain('sparktype-cta__button');
    expect(safe).toContain('href="/go"');
    expect(safe).toContain('<strong>this</strong>');
  });

  test('isValidCtaHref accepts web, mail and site URLs and rejects active content', () => {
    expect(isValidCtaHref('https://example.com')).toBe(true);
    expect(isValidCtaHref('http://example.com')).toBe(true);
    expect(isValidCtaHref('mailto:hello@example.com')).toBe(true);
    expect(isValidCtaHref('/signup')).toBe(true);
    expect(isValidCtaHref('#section')).toBe(true);
    expect(isValidCtaHref('javascript:alert(1)')).toBe(false);
    expect(isValidCtaHref(' JAVAscript:alert(1)')).toBe(false);
    expect(isValidCtaHref('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(isValidCtaHref('vbscript:msgbox(1)')).toBe(false);
    expect(isValidCtaHref('ftp://example.com/file')).toBe(false);
    expect(isValidCtaHref('not a url')).toBe(false);
    expect(isValidCtaHref('')).toBe(false);
  });
});

function renderCtaNode(attrs: Record<string, unknown>, selected = true) {
  const updateAttributes = vi.fn();
  const props = {
    node: { attrs },
    updateAttributes,
    selected,
    extension: { options: {} },
  } as unknown as ReactNodeViewProps<HTMLDivElement>;

  const view = render(createElement(CallToActionNodeView, props));

  return { ...view, updateAttributes };
}

describe('CTA node view', () => {
  test('renders the layout, alignment and colour with editor palette values', () => {
    const { container } = renderCtaNode({
      layout: 'minimal',
      align: 'center',
      color: 'blue',
      button: 'Go',
      href: '/go',
    });
    const card = container.querySelector('.sparktype-cta') as HTMLElement;

    expect(card.className).toContain('sparktype-cta--minimal');
    expect(card.className).toContain('sparktype-cta--align-center');
    // Editor chrome mirrors the alignment too, so the canvas matches the site.
    expect(card.className).toContain('cta-card--align-center');
    expect(card.className).toContain('sparktype-color--blue');
    expect(card.style.getPropertyValue('--callout-editor-bg')).toBe('#e8f1fd');
    expect(card.style.backgroundColor).toBe('');
    expect(screen.getByText('Go')).toBeInTheDocument();
  });

  test('an image renders through the image src when no site is available', () => {
    const { container } = renderCtaNode({
      layout: 'immersive',
      button: 'Go',
      href: '/go',
      image: 'assets/images/hero.jpg',
    });

    expect(container.querySelector('.sparktype-cta__image')).toHaveAttribute(
      'src',
      'assets/images/hero.jpg',
    );
  });
});

describe('CTA settings', () => {
  test('rejects a javascript: URL and does not commit it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(createElement(CallToActionSettings, { attrs: { href: '' }, onChange }));

    const field = screen.getByLabelText('Button URL');
    await user.type(field, 'javascript:alert(1)');
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/http\(s\), mailto or a site path/)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  test('accepts a site path', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(createElement(CallToActionSettings, { attrs: { href: '' }, onChange }));

    await user.type(screen.getByLabelText('Button URL'), '/signup');

    expect(onChange).toHaveBeenCalledWith({ href: '/signup' });
  });

  test('changing controls reports the new attribute values', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(createElement(CallToActionSettings, { attrs: {}, onChange }));

    await user.click(screen.getByRole('button', { name: 'Center' }));
    expect(onChange).toHaveBeenCalledWith({ align: 'center' });

    await user.click(screen.getByRole('button', { name: 'Background: Blue' }));
    expect(onChange).toHaveBeenCalledWith({ color: 'blue' });

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith({ buttonColor: 'dark' });

    await user.click(screen.getByRole('switch', { name: 'Open in new tab' }));
    expect(onChange).toHaveBeenCalledWith({ target: '_blank' });
  });
});

describe('CTA selection', () => {
  test('putting the cursor inside the CTA shows the card chrome', async () => {
    let current: Editor | null = null;

    function Harness() {
      const editor = useEditor({
        extensions: [
          StarterKit.configure({ codeBlock: false, link: false, underline: false }),
          Markdown,
          Link,
          ...getCardExtensions(),
        ],
        content: ':::cta{button="Go" href="/go"}\nBody text\n:::',
        contentType: 'markdown',
        immediatelyRender: true,
      });
      current = editor;

      return editor
        ? createElement(
            EditorContext.Provider,
            { value: { editor } },
            createElement(EditorContent, { editor }),
          )
        : null;
    }

    render(createElement(Harness));

    await waitFor(() => {
      expect(document.querySelector('.sparktype-cta')).not.toBeNull();
    });

    expect(current).not.toBeNull();
    let ctaPos = -1;
    current!.state.doc.forEach((node, offset) => {
      if (node.type.name === 'cta') {
        ctaPos = offset;
      }
    });
    expect(ctaPos).toBeGreaterThanOrEqual(0);

    current!.commands.setTextSelection(ctaPos + 2);

    await waitFor(() => {
      expect(screen.getByRole('toolbar', { name: 'Call to action tools' })).toBeInTheDocument();
    });
    expect(screen.getByRole('region', { name: 'Call to action settings' })).toBeInTheDocument();
  });
});
