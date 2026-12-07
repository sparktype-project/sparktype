import { afterEach, describe, expect, test } from 'vitest';
import { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { render, screen } from '@testing-library/react';
import { SparktypeVideo } from '../extensions/SparktypeVideo';
import { MediaEmbed } from '../extensions/MediaEmbed';
import { NODE_NAMES } from '../constants';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      SparktypeVideo,
      MediaEmbed,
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
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

const VIDEO_MARKUP =
  '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata"></video>';

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

describe('video card', () => {
  test('existing video markup re-saves identically', () => {
    const fixtures = [
      VIDEO_MARKUP,
      '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata" data-sparktype-upload="true" data-sparktype-service-id="cloudinary" data-sparktype-video-src="videos/demo" data-sparktype-poster="https://cdn.example.com/demo.jpg" data-sparktype-width="1920" data-sparktype-height="1080" data-sparktype-duration="42" data-sparktype-provider-publicId="videos/demo"></video>',
    ];

    for (const fixture of fixtures) {
      const editor = createEditor(fixture);
      expect(editor.getMarkdown().trim()).toBe(fixture);
    }
  });

  test('a video with a caption and wide width serializes inside a figure', () => {
    const editor = createEditor(VIDEO_MARKUP);

    editor
      .chain()
      .setNodeSelection(0)
      .updateAttributes(NODE_NAMES.video, { width: 'wide', caption: 'A clip' })
      .run();

    expect(editor.getMarkdown().trim()).toBe(
      `:::figure{width="wide"}\n${VIDEO_MARKUP}\nA clip\n:::`,
    );
  });

  test('a captioned video figure parses back to the same attributes', () => {
    const source = `:::figure{width="wide"}\n${VIDEO_MARKUP}\nA clip\n:::`;
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node).toMatchObject({
      type: NODE_NAMES.video,
      attrs: {
        src: 'https://cdn.example.com/demo.mp4',
        width: 'wide',
        caption: 'A clip',
        loop: false,
      },
    });
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('loop is stored as data-sparktype-loop and round-trips inside a figure', () => {
    const source = `:::figure\n<video src="https://cdn.example.com/demo.mp4" controls preload="metadata" loop data-sparktype-loop="true"></video>\nA looping clip\n:::`;
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.attrs?.loop).toBe(true);
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('a bare looping figure collapses to the plain video form without losing loop', () => {
    const markup =
      '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata" loop data-sparktype-loop="true"></video>';
    const editor = createEditor(`:::figure\n${markup}\n:::`);

    expect(blocks(editor)[0]?.attrs?.loop).toBe(true);
    expect(editor.getMarkdown().trim()).toBe(markup);
  });

  test('setting loop on a plain video writes the loop marker', () => {
    const editor = createEditor(VIDEO_MARKUP);

    editor.chain().setNodeSelection(0).updateAttributes(NODE_NAMES.video, { loop: true }).run();
    const markdown = editor.getMarkdown();

    expect(markdown).toContain('loop');
    expect(markdown).toContain('data-sparktype-loop="true"');
    expect(markdown.startsWith('<video ')).toBe(true);
  });

  test('an embed with a caption and width round-trips inside a figure', () => {
    const embed =
      '<iframe src="https://www.youtube.com/embed/abc" data-sparktype-embed-url="https://www.youtube.com/watch?v=abc" allowfullscreen="true"></iframe>';
    const source = `:::figure{width="full"}\n${embed}\nWatch this\n:::`;
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node).toMatchObject({
      type: NODE_NAMES.mediaEmbed,
      attrs: {
        url: 'https://www.youtube.com/watch?v=abc',
        width: 'full',
        caption: 'Watch this',
      },
    });
    expect(editor.getMarkdown().trim()).toBe(source);
  });

  test('a plain embed keeps its previous markup', () => {
    const embed =
      '<iframe src="https://www.youtube.com/embed/abc" data-sparktype-embed-url="https://www.youtube.com/watch?v=abc" allowfullscreen="true"></iframe>';
    const editor = createEditor(embed);

    expect(editor.getMarkdown().trim()).toBe(embed);
  });

  test('the selected video card shows card chrome with caption and loop controls', async () => {
    function Harness() {
      const editor = useEditor({
        extensions: [
          StarterKit.configure({ codeBlock: false, link: false, underline: false }),
          Markdown,
          Link,
          SparktypeVideo,
          MediaEmbed,
        ],
        content: VIDEO_MARKUP,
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

    expect(await screen.findByLabelText('Video caption')).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Loop' })).toBeInTheDocument();
    expect(await screen.findByRole('group', { name: 'Video' })).toBeInTheDocument();
  });
});
