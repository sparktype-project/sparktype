import { afterEach, describe, expect, test } from 'vitest';
import { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { render, screen } from '@testing-library/react';
import { SparktypeImage } from '../extensions/SparktypeImage';
import { NODE_NAMES } from '../constants';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      SparktypeImage.configure({ siteId: 'site-1' }),
    ],
    content: markdown,
    contentType: 'markdown',
  });

  editors.push(editor);
  return editor;
}

interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

describe('image card', () => {
  test('a plain image re-saves exactly as before', () => {
    const fixtures = [
      '![Hero](assets/images/hero.jpg)',
      '![Hero](assets/images/hero.jpg "Hero title")',
      '![Café 日本](https://example.com/photo.png)',
    ];

    for (const fixture of fixtures) {
      const editor = createEditor(fixture);
      expect(editor.getMarkdown().trim()).toBe(fixture);
    }
  });

  test('wide and caption serialize inside a figure directive', () => {
    const editor = createEditor();
    editor.chain()
      .insertContent({
        type: NODE_NAMES.image,
        attrs: {
          src: 'assets/images/hero.jpg',
          alt: 'Hero',
          title: null,
          imageRef: { serviceId: 'local', src: 'assets/images/hero.jpg', alt: 'Hero' },
        },
      })
      .run();

    editor.chain().setNodeSelection(0).setImageWidth('wide').setImageCaption('A wide hero').run();

    expect(editor.getMarkdown().trim()).toBe(
      ':::figure{width="wide"}\n![Hero](assets/images/hero.jpg)\nA wide hero\n:::',
    );
  });

  test('a figure parses back to the same attributes', () => {
    const source = ':::figure{width="wide" href="https://example.com"}\n![Hero](assets/images/hero.jpg "Hero title")\nA wide hero\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node).toMatchObject({
      type: NODE_NAMES.image,
      attrs: {
        src: 'assets/images/hero.jpg',
        alt: 'Hero',
        title: 'Hero title',
        width: 'wide',
        caption: 'A wide hero',
        href: 'https://example.com',
      },
    });
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('captions with quotes, emoji and unicode round-trip', () => {
    const source = ':::figure{width="full"}\n![Café](assets/images/hero.jpg)\nHe said "hi" — café 日本 💡\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.caption).toBe('He said "hi" — café 日本 💡');
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('a figure with only a width keeps no caption line', () => {
    const source = ':::figure{width="full"}\n![Hero](assets/images/hero.jpg)\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs).toMatchObject({ width: 'full', caption: null });
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('setImageHref rejects javascript and data URLs', () => {
    const editor = createEditor('![Hero](assets/images/hero.jpg)');

    for (const unsafe of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,hi', 'vbscript:msgbox(1)']) {
      const applied = editor.chain().setNodeSelection(0).setImageHref(unsafe).run();
      expect(applied).toBe(false);
      expect(blocks(editor)[0]?.attrs?.href).toBeNull();
    }

    const applied = editor.chain().setNodeSelection(0).setImageHref('https://example.com/a').run();
    expect(applied).toBe(true);
    expect(blocks(editor)[0]?.attrs?.href).toBe('https://example.com/a');
    expect(editor.getMarkdown().trim()).toBe(
      ':::figure{href="https://example.com/a"}\n![Hero](assets/images/hero.jpg)\n:::',
    );
  });

  test('setImageHref accepts mailto and site-relative paths', () => {
    const accepted = ['mailto:hi@example.com', '/about', './contact', '#top'];

    for (const href of accepted) {
      const editor = createEditor('![Hero](assets/images/hero.jpg)');
      const applied = editor.chain().setNodeSelection(0).setImageHref(href).run();

      expect(applied).toBe(true);
      expect(blocks(editor)[0]?.attrs?.href).toBe(href);
    }
  });

  test('clearing the href returns the image to the plain markdown form', () => {
    const editor = createEditor(
      ':::figure{href="https://example.com"}\n![Hero](assets/images/hero.jpg)\n:::',
    );

    editor.chain().setNodeSelection(0).setImageHref('').run();

    expect(blocks(editor)[0]?.attrs?.href).toBeNull();
    expect(editor.getMarkdown().trim()).toBe('![Hero](assets/images/hero.jpg)');
  });

  test('an unclosed figure stays plain text and does not swallow later blocks', () => {
    const editor = createEditor(
      ':::figure{width="wide"}\n![Hero](assets/images/hero.jpg)\n\n# Later heading\n\nAfter.',
    );
    const content = blocks(editor);

    expect(content.map((node) => node.type)).toContain('heading');
    expect(content[0]?.type).toBe('paragraph');
    expect(JSON.stringify(content[0])).toContain(':::figure');
  });

  test('the selected image card shows card chrome with a caption field', async () => {
    function Harness() {
      const editor = useEditor({
        extensions: [
          StarterKit.configure({ codeBlock: false, link: false, underline: false }),
          Markdown,
          Link,
          SparktypeImage.configure({ siteId: 'site-1' }),
        ],
        content: '![Hero](assets/images/hero.jpg)',
        contentType: 'markdown',
        immediatelyRender: true,
      });

      if (!editor) {
        return null;
      }

      editor.commands.setNodeSelection(0);

      return <EditorContent editor={editor} />;
    }

    render(<Harness />);

    expect(await screen.findByLabelText('Image caption')).toBeInTheDocument();
    expect(await screen.findByRole('group', { name: 'Image' })).toBeInTheDocument();
  });
});
