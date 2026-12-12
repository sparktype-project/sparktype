import { createElement, type ComponentType, type ReactNode } from 'react';
import type { Editor, Range } from '@tiptap/core';
import {
  Code2,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Images,
  Library,
  List,
  ListOrdered,
  Megaphone,
  MessageSquareQuote,
  Minus,
  Pilcrow,
  Quote,
  Table2,
  Video,
} from 'lucide-react';
import type {} from '../extensions/SlashCommands';
import { DEFAULT_COLLECTION_VIEW_ATTRS, getEmbedProvider, getEmbedSrc, isDirectVideoUrl, isValidUrl } from '../helpers';
import { NODE_NAMES } from '../constants';
import { CARD_GROUP_LABELS, CARD_GROUP_ORDER, type CardGroup } from './constants';

export type { CardGroup };

export interface CardInsertContext {
  editor: Editor;
  range: Range;
  /** The text after the first space in the slash query, for cards that accept a URL. */
  param?: string;
}

export interface CardDefinition {
  id: string;
  title: string;
  description: string;
  group: CardGroup;
  keywords: string[];
  icon: ReactNode;
  insert: (context: CardInsertContext) => void;
  /** True when `/id <param>` inserts directly, for example `/image <url>`. */
  acceptsParam?: boolean;
}

const ICON_CLASS = 'h-4 w-4';

function icon(component: ComponentType<{ className?: string }>): ReactNode {
  return createElement(component, { className: ICON_CLASS });
}

function isInsertableUrl(value: string): boolean {
  if (/^\s*(?:javascript|vbscript|data):/i.test(value)) {
    return false;
  }

  return isValidUrl(value) || value.startsWith('/');
}

function replaceRange(editor: Editor, range: Range) {
  return editor.chain().focus().deleteRange(range);
}

function insertImage(editor: Editor, src: string) {
  editor
    .chain()
    .focus()
    .insertContent({
      type: NODE_NAMES.image,
      attrs: {
        src,
        alt: '',
        title: null,
        imageRef: null,
      },
    })
    .run();
}

function insertVideo(editor: Editor, src: string) {
  if (isDirectVideoUrl(src)) {
    editor
      .chain()
      .focus()
      .insertContent({
        type: NODE_NAMES.video,
        attrs: {
          src,
          poster: null,
          isUpload: false,
          videoRef: null,
        },
      })
      .run();
    return;
  }

  editor
    .chain()
    .focus()
    .insertContent({
      type: NODE_NAMES.mediaEmbed,
      attrs: {
        url: src,
        embedSrc: getEmbedSrc(src),
        provider: getEmbedProvider(src),
      },
    })
    .run();
}

const defaultCards: CardDefinition[] = [
  {
    id: 'paragraph',
    title: 'Text',
    description: 'Plain paragraph',
    group: 'text',
    keywords: ['paragraph', 'text', 'body'],
    icon: icon(Pilcrow),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).setParagraph().run();
    },
  },
  {
    id: 'heading-1',
    title: 'Heading 1',
    description: 'Top-level section title',
    group: 'text',
    keywords: ['h1', 'title', 'heading'],
    icon: icon(Heading1),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).setHeading({ level: 1 }).run();
    },
  },
  {
    id: 'heading-2',
    title: 'Heading 2',
    description: 'Section title',
    group: 'text',
    keywords: ['h2', 'subtitle', 'heading'],
    icon: icon(Heading2),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).setHeading({ level: 2 }).run();
    },
  },
  {
    id: 'heading-3',
    title: 'Heading 3',
    description: 'Subsection title',
    group: 'text',
    keywords: ['h3', 'subheading', 'heading'],
    icon: icon(Heading3),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).setHeading({ level: 3 }).run();
    },
  },
  {
    id: 'bullet-list',
    title: 'Bulleted list',
    description: 'Unordered points',
    group: 'text',
    keywords: ['list', 'bullet', 'ul'],
    icon: icon(List),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).toggleBulletList().run();
    },
  },
  {
    id: 'ordered-list',
    title: 'Numbered list',
    description: 'Ordered steps',
    group: 'text',
    keywords: ['list', 'ordered', 'ol', 'numbered'],
    icon: icon(ListOrdered),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).toggleOrderedList().run();
    },
  },
  {
    id: 'blockquote',
    title: 'Quote',
    description: 'Quoted passage',
    group: 'text',
    keywords: ['quote', 'blockquote'],
    icon: icon(Quote),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).toggleBlockquote().run();
    },
  },
  {
    id: 'code-block',
    title: 'Code block',
    description: 'Preformatted code',
    group: 'text',
    keywords: ['code', 'snippet', 'pre'],
    icon: icon(Code2),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).toggleCodeBlock().run();
    },
  },
  {
    id: 'divider',
    title: 'Divider',
    description: 'Horizontal rule',
    group: 'text',
    keywords: ['divider', 'hr', 'rule'],
    icon: icon(Minus),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).setHorizontalRule().run();
    },
  },
  {
    id: 'table',
    title: 'Table',
    description: 'Grid of rows and columns',
    group: 'text',
    keywords: ['table', 'grid'],
    icon: icon(Table2),
    insert: ({ editor, range }) => {
      replaceRange(editor, range)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run();
    },
  },
  {
    id: 'image',
    title: 'Image',
    description: 'Upload an image or paste a URL',
    group: 'media',
    keywords: ['image', 'photo', 'picture'],
    icon: icon(ImageIcon),
    acceptsParam: true,
    insert: ({ editor, range, param }) => {
      replaceRange(editor, range).run();

      if (param && isInsertableUrl(param)) {
        insertImage(editor, param);
        return;
      }

      editor.commands.requestImageUpload();
    },
  },
  {
    id: 'image-url',
    title: 'Image by URL',
    description: 'Insert an image from a web address',
    group: 'media',
    keywords: ['image', 'photo', 'url', 'link'],
    icon: icon(ImageIcon),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).run();
      editor.commands.openImageUrlDialog();
    },
  },
  {
    id: 'video',
    title: 'Video',
    description: 'Upload a video or paste a URL',
    group: 'media',
    keywords: ['video', 'clip', 'movie'],
    icon: icon(Video),
    acceptsParam: true,
    insert: ({ editor, range, param }) => {
      replaceRange(editor, range).run();

      if (param && isInsertableUrl(param)) {
        insertVideo(editor, param);
        return;
      }

      editor.commands.openVideoUrlDialog();
    },
  },
  {
    id: 'video-url',
    title: 'Video by URL',
    description: 'Embed from YouTube, Vimeo or a file',
    group: 'media',
    keywords: ['video', 'url', 'embed'],
    icon: icon(Video),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).run();
      editor.commands.openVideoUrlDialog();
    },
  },
  {
    id: 'video-upload',
    title: 'Upload video',
    description: 'Choose a video from your computer',
    group: 'media',
    keywords: ['video', 'upload', 'file'],
    icon: icon(Video),
    insert: ({ editor, range }) => {
      replaceRange(editor, range).run();
      editor.commands.requestVideoUpload();
    },
  },
  {
    id: 'collection-view',
    title: 'Collection view',
    description: 'List posts from a collection',
    group: 'layout',
    keywords: ['collection', 'posts', 'listing', 'grid'],
    icon: icon(Library),
    insert: ({ editor, range }) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent({
          type: NODE_NAMES.collectionView,
          attrs: DEFAULT_COLLECTION_VIEW_ATTRS,
        })
        .run();
    },
  },
  {
    id: 'columns',
    title: 'Columns',
    description: 'Equal columns you can fill with content',
    group: 'layout',
    keywords: ['columns', 'layout', 'grid', 'three'],
    icon: icon(Columns3),
    insert: ({ editor, range }) => {
      const content = {
        type: NODE_NAMES.columns,
        content: Array.from({ length: 3 }, () => ({
          type: NODE_NAMES.column,
          content: [{ type: 'paragraph' }],
        })),
      };
      // A columns card is not a `block`, so it cannot live inside a column.
      // Inserting from inside one places the card after the enclosing block.
      const $from = editor.state.doc.resolve(range.from);
      const pos =
        $from.depth > 1 ? $from.after(1) - (range.to - range.from) : range.from;

      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContentAt(pos, content)
        .run();
    },
  },
];

const cards: CardDefinition[] = [...defaultCards];

registerCard({
  id: 'gallery',
  title: 'Gallery',
  description: 'A row of images, up to nine',
  group: 'media',
  keywords: ['gallery', 'photos', 'grid', 'album'],
  icon: icon(Images),
  insert: ({ editor, range }) => {
    editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertContent({
        type: NODE_NAMES.gallery,
        attrs: {
          images: [],
          caption: null,
        },
      })
      .run();
  },
});

/** Add a card to the menu, or replace the entry with the same id in place. */
export function registerCard(definition: CardDefinition): void {
  const index = cards.findIndex((card) => card.id === definition.id);

  if (index === -1) {
    cards.push(definition);
    return;
  }

  cards[index] = definition;
}

/** Every registered card, in menu order. */
export function getCards(): CardDefinition[] {
  return [...cards];
}

/**
 * Split a slash query into the command and its optional parameter.
 * The parameter is everything after the first space, so URLs and button text
 * survive intact.
 */
export function parseSlashQuery(query: string): { command: string; param?: string } {
  const trimmed = query.trim();
  const separator = trimmed.indexOf(' ');

  if (separator === -1) {
    return { command: trimmed };
  }

  const param = trimmed.slice(separator + 1).trim();

  return {
    command: trimmed.slice(0, separator),
    param: param === '' ? undefined : param,
  };
}

/** Filter cards on title and keywords, case-insensitively, keeping registry order. */
export function filterCards(cardList: CardDefinition[], query: string): CardDefinition[] {
  const { command } = parseSlashQuery(query);
  const normalized = command.toLowerCase();

  if (normalized === '') {
    return [...cardList];
  }

  return cardList.filter(
    (card) =>
      card.title.toLowerCase().includes(normalized) ||
      card.keywords.some((keyword) => keyword.toLowerCase().includes(normalized)),
  );
}

export interface CardGroupSection {
  group: CardGroup;
  label: string;
  items: CardDefinition[];
}

/** Group cards for display, in a fixed order, dropping empty groups. */
export function groupCards(cardList: CardDefinition[]): CardGroupSection[] {
  return CARD_GROUP_ORDER.map((group) => ({
    group,
    label: CARD_GROUP_LABELS[group],
    items: cardList.filter((card) => card.group === group),
  })).filter((section) => section.items.length > 0);
}

registerCard({
  id: 'callout',
  title: 'Callout',
  description: 'Highlighted note with an emoji',
  group: 'cards',
  keywords: ['callout', 'note', 'tip', 'warning', 'info', 'aside', 'banner'],
  icon: icon(MessageSquareQuote),
  insert: ({ editor, range }) => {
    editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertContent({ type: 'callout', content: [{ type: 'paragraph' }] })
      .run();
  },
});

registerCard({
  id: 'cta',
  title: 'Call to action',
  description: 'Panel with a button and a link',
  group: 'cards',
  keywords: ['cta', 'call to action', 'button', 'signup', 'banner', 'promo'],
  icon: icon(Megaphone),
  insert: ({ editor, range }) => {
    editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertContent({
        type: 'cta',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Tell people what happens next.' }] }],
      })
      .run();
  },
});
