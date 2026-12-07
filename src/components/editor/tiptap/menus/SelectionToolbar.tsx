import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { PluginKey } from '@tiptap/pm/state';
import {
  Bold,
  Code,
  ExternalLink,
  Heading2,
  Heading3,
  Italic,
  Link2,
  Pencil,
  Quote,
  Trash2,
} from 'lucide-react';
import type { StructureNode } from '@/core/types';
import { Input } from '@/core/components/ui/input';
import { useAppStore } from '@/core/state/useAppStore';
import { isSafeLinkHref, normalizeHref, searchSitePages } from '../cards/linkSearch';
import { shouldShowSelectionToolbar, useSelectionGate } from './useSelectionGate';

export interface SelectionToolbarProps {
  editor: Editor;
  siteId?: string;
}

export interface SelectionToolbarPanelProps {
  editor: Editor;
  /** Site structure used by the link field's page search. */
  structure?: StructureNode[];
}

function ToolbarIconButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(event) => {
        event.preventDefault();
        onClick();
      }}
      className={`flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground ${
        active ? 'bg-accent text-accent-foreground' : ''
      }`}
    >
      {children}
    </button>
  );
}

/**
 * The formatting toolbar and the inline link field. Rendered inside the
 * bubble-menu positioning layer by {@link SelectionToolbar}, and directly by
 * tests.
 */
export function SelectionToolbarPanel({ editor, structure = [] }: SelectionToolbarPanelProps) {
  const [mode, setMode] = useState<'format' | 'link'>('format');
  const [draft, setDraft] = useState('');
  const [editingLink, setEditingLink] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      link: current.isActive('link'),
      heading2: current.isActive('heading', { level: 2 }),
      heading3: current.isActive('heading', { level: 3 }),
      blockquote: current.isActive('blockquote'),
      code: current.isActive('code'),
      href: (current.getAttributes('link').href as string | undefined) ?? null,
    }),
  });

  const toggleHeading = (level: 2 | 3) => {
    if (editor.isActive('heading', { level })) {
      editor.chain().focus(undefined, { scrollIntoView: false }).setParagraph().run();
      return;
    }

    editor.chain().focus(undefined, { scrollIntoView: false }).toggleHeading({ level }).run();
  };

  const openLinkField = () => {
    const href = editor.getAttributes('link').href as string | undefined;

    setDraft(href ?? '');
    setEditingLink(!href);
    setError(null);
    setMode('link');
  };

  const applyLink = (value: string) => {
    const href = normalizeHref(value);

    if (!isSafeLinkHref(href)) {
      setError('Enter a web address, like https://example.com');
      return;
    }

    editor.chain().focus(undefined, { scrollIntoView: false }).extendMarkRange('link').setLink({ href }).run();
    setEditingLink(false);
    setError(null);
    setMode('format');
  };

  if (mode === 'link') {
    if (state.href && !editingLink) {
      return (
        <div className="flex items-center gap-1">
          <a
            href={state.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open link"
            className="flex h-8 items-center gap-1 rounded-md px-2 text-sm text-primary underline underline-offset-4"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            Open
          </a>
          <button
            type="button"
            aria-label="Edit link"
            className="flex h-8 items-center gap-1 rounded-md px-2 text-sm hover:bg-accent"
            onMouseDown={(event) => {
              event.preventDefault();
              setDraft(state.href ?? '');
              setEditingLink(true);
            }}
          >
            <Pencil className="h-4 w-4" aria-hidden />
            Edit
          </button>
          <button
            type="button"
            aria-label="Remove link"
            className="flex h-8 items-center gap-1 rounded-md px-2 text-sm hover:bg-accent"
            onMouseDown={(event) => {
              event.preventDefault();
              editor.chain().focus(undefined, { scrollIntoView: false }).extendMarkRange('link').unsetLink().run();
              setMode('format');
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            Remove
          </button>
        </div>
      );
    }

    const results = searchSitePages(structure, draft);

    return (
      <div className="w-72 p-1">
        <Input
          aria-label="Link URL"
          placeholder="Search pages or paste a URL"
          value={draft}
          autoFocus
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              applyLink(draft);
            }

            if (event.key === 'Escape') {
              event.preventDefault();
              setMode('format');
              setError(null);
            }
          }}
        />
        {error ? (
          <p role="alert" className="mt-1 px-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        {results.length > 0 ? (
          <div role="listbox" aria-label="Site pages" className="mt-1 max-h-48 overflow-y-auto">
            {results.map((page) => (
              <button
                key={page.path}
                type="button"
                role="option"
                aria-selected={false}
                className="flex w-full flex-col rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
                onMouseDown={(event) => {
                  event.preventDefault();
                  applyLink(page.path);
                }}
              >
                <span className="truncate">{page.title}</span>
                <span className="truncate text-xs text-muted-foreground">{page.path}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <ToolbarIconButton
        label="Bold"
        active={state.bold}
        onClick={() => editor.chain().focus(undefined, { scrollIntoView: false }).toggleBold().run()}
      >
        <Bold className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton
        label="Italic"
        active={state.italic}
        onClick={() => editor.chain().focus(undefined, { scrollIntoView: false }).toggleItalic().run()}
      >
        <Italic className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton label="Link" active={state.link} onClick={openLinkField}>
        <Link2 className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton label="Heading 2" active={state.heading2} onClick={() => toggleHeading(2)}>
        <Heading2 className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton label="Heading 3" active={state.heading3} onClick={() => toggleHeading(3)}>
        <Heading3 className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton
        label="Quote"
        active={state.blockquote}
        onClick={() => editor.chain().focus(undefined, { scrollIntoView: false }).toggleBlockquote().run()}
      >
        <Quote className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
      <ToolbarIconButton
        label="Code"
        active={state.code}
        onClick={() => editor.chain().focus(undefined, { scrollIntoView: false }).toggleCode().run()}
      >
        <Code className="h-4 w-4" aria-hidden />
      </ToolbarIconButton>
    </div>
  );
}

/**
 * The selection toolbar, positioned by TipTap's bubble menu. The gate supplies
 * the wait-for-a-drag behaviour; the bubble menu supplies the placement.
 */
export function SelectionToolbar({ editor, siteId }: SelectionToolbarProps) {
  const { visible } = useSelectionGate({ editor });
  const structure = useAppStore((app) =>
    siteId ? app.getSiteById(siteId)?.manifest.structure : undefined,
  );

  /**
   * The bubble menu only re-reads `shouldShow` when its plugin options update,
   * and that update does not show the menu by itself. Keep the predicate stable
   * and read the gate through a ref, then drive show/hide with the plugin's own
   * meta messages, so a drag that ends without another editor transaction still
   * opens the toolbar.
   */
  const pluginKey = useMemo(() => new PluginKey('selectionToolbar'), []);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const shouldShow = useCallback(
    () => visibleRef.current && shouldShowSelectionToolbar(editor),
    [editor],
  );

  useEffect(() => {
    if (editor.isDestroyed) {
      return;
    }

    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, visible ? 'show' : 'hide'));

    if (!visible) {
      return;
    }

    // The plugin's `show` message positions before it marks the menu visible,
    // so ask for a position once it is on screen.
    const frame = requestAnimationFrame(() => {
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'updatePosition'));
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [editor, pluginKey, visible]);

  return (
    <BubbleMenu
      editor={editor}
      pluginKey={pluginKey}
      style={{ zIndex: 80 }}
      className="rounded-md border bg-background p-1 shadow-sm"
      data-selection-toolbar="true"
      shouldShow={shouldShow}
    >
      <SelectionToolbarPanel editor={editor} structure={structure} />
    </BubbleMenu>
  );
}
