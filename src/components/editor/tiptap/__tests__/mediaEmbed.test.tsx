import { afterEach, describe, expect, test, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MediaEmbed } from '../extensions/MediaEmbed';
import { NODE_NAMES } from '../constants';

const playerMounts = vi.hoisted(() => [] as string[]);

vi.mock('react-player', () => ({
  default: ({ src }: { src: string }) => {
    playerMounts.push(src);
    return null;
  },
}));

const YOUTUBE_EMBED =
  '<iframe src="https://www.youtube.com/embed/abc" data-sparktype-embed-url="https://www.youtube.com/watch?v=abc" allowfullscreen="true"></iframe>';
const VIMEO_EMBED =
  '<iframe src="https://player.vimeo.com/video/123" data-sparktype-embed-url="https://vimeo.com/123" allowfullscreen="true"></iframe>';
const UNKNOWN_EMBED =
  '<iframe src="https://media.example.com/player/1" data-sparktype-embed-url="https://media.example.com/player/1" allowfullscreen="true"></iframe>';
const TWITTER_EMBED =
  '<iframe src="https://platform.twitter.com/embed/Tweet.html?id=1" data-sparktype-embed-url="https://twitter.com/example/status/1" allowfullscreen="true"></iframe>';

function TestEditorHarness({
  markdown,
  editorRef,
}: {
  markdown: string;
  editorRef?: { current: Editor | null };
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      MediaEmbed,
    ],
    content: markdown,
    contentType: 'markdown',
    immediatelyRender: true,
  });

  if (editor && editorRef) {
    editorRef.current = editor;
  }

  if (!editor) {
    return null;
  }

  return <EditorContent editor={editor} />;
}

afterEach(() => {
  playerMounts.length = 0;
});

describe('media embed placeholder', () => {
  test('waits behind a provider placeholder until Load player is activated', async () => {
    const user = userEvent.setup();
    render(<TestEditorHarness markdown={YOUTUBE_EMBED} />);

    const button = await screen.findByRole('button', { name: /load player/i });
    expect(button).toHaveTextContent('Load player');
    expect(button).toHaveAccessibleName(/youtube/i);
    expect(screen.getByText(/youtube/i)).toBeInTheDocument();
    expect(playerMounts).toHaveLength(0);
    expect(document.querySelector('iframe')).toBeNull();
    expect(
      document.querySelector('script[src*="youtube"], script[src*="wistia"], script[src*="spotify"]'),
    ).toBeNull();

    button.focus();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(playerMounts).toEqual(['https://www.youtube.com/watch?v=abc']);
    expect(screen.queryByRole('button', { name: /load player/i })).not.toBeInTheDocument();
  });

  test('names an unknown URL host in the placeholder', async () => {
    render(<TestEditorHarness markdown={UNKNOWN_EMBED} />);

    expect(await screen.findByText('media.example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /load player/i })).toHaveAccessibleName(
      /media\.example\.com/i,
    );
    expect(playerMounts).toHaveLength(0);
  });

  test('keeps the choice local to one embed and never saves it into content', async () => {
    const user = userEvent.setup();
    const source = `:::figure\n${YOUTUBE_EMBED}\nFirst\n:::\n\n:::figure\n${VIMEO_EMBED}\nSecond\n:::`;
    const editorRef: { current: Editor | null } = { current: null };
    render(<TestEditorHarness markdown={source} editorRef={editorRef} />);
    await act(async () => {
      await Promise.resolve();
    });

    const buttons = await screen.findAllByRole('button', { name: /load player/i });
    expect(buttons).toHaveLength(2);
    const markdownBefore = editorRef.current?.getMarkdown().trim();
    expect(markdownBefore).toBe(source);

    await user.click(buttons[0]);

    expect(playerMounts).toEqual(['https://www.youtube.com/watch?v=abc']);
    expect(screen.getAllByRole('button', { name: /load player/i })).toHaveLength(1);
    expect(screen.getByText(/vimeo/i)).toBeInTheDocument();
    expect(editorRef.current?.getMarkdown().trim()).toBe(markdownBefore);
    expect(editorRef.current?.getJSON().content?.[0]?.attrs).not.toHaveProperty('loaded');
  });

  test('a changed URL returns the embed to the placeholder', async () => {
    const user = userEvent.setup();
    const editorRef: { current: Editor | null } = { current: null };
    render(<TestEditorHarness markdown={YOUTUBE_EMBED} editorRef={editorRef} />);

    await user.click(await screen.findByRole('button', { name: /load player/i }));
    expect(playerMounts).toEqual(['https://www.youtube.com/watch?v=abc']);

    act(() => {
      editorRef.current
        ?.chain()
        .setNodeSelection(0)
        .updateAttributes(NODE_NAMES.mediaEmbed, {
          url: 'https://vimeo.com/123',
          embedSrc: 'https://player.vimeo.com/video/123',
          provider: 'vimeo',
        })
        .run();
    });

    expect(await screen.findByText('Vimeo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /load player/i })).toHaveAccessibleName(/vimeo/i);
    expect(playerMounts).toEqual(['https://www.youtube.com/watch?v=abc']);

    await user.click(screen.getByRole('button', { name: /load player/i }));
    expect(playerMounts).toEqual(['https://www.youtube.com/watch?v=abc', 'https://vimeo.com/123']);
  });

  test('a removed and re-added embed starts at the placeholder again', async () => {
    const user = userEvent.setup();
    const first = render(<TestEditorHarness markdown={YOUTUBE_EMBED} />);

    await user.click(await screen.findByRole('button', { name: /load player/i }));
    expect(playerMounts).toHaveLength(1);

    first.unmount();
    render(<TestEditorHarness markdown={YOUTUBE_EMBED} />);

    expect(await screen.findByRole('button', { name: /load player/i })).toBeInTheDocument();
    expect(playerMounts).toHaveLength(1);
  });

  test('a twitter embed waits behind the placeholder and then shows its link', async () => {
    const user = userEvent.setup();
    render(<TestEditorHarness markdown={TWITTER_EMBED} />);

    const button = await screen.findByRole('button', { name: /load player/i });
    expect(button).toHaveAccessibleName(/twitter/i);
    expect(screen.getByText('Twitter')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    await user.click(button);

    expect(screen.getByRole('link', { name: 'https://twitter.com/example/status/1' })).toBeInTheDocument();
    expect(playerMounts).toHaveLength(0);
  });
});
