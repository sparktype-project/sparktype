import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion, {
  type SuggestionKeyDownProps,
  type SuggestionProps,
} from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import {
  filterCards,
  getCards,
  groupCards,
  parseSlashQuery,
  type CardDefinition,
} from '../cards/cardRegistry';
import { SlashMenu, type SlashMenuProps, type SlashMenuRef } from '../menus/SlashMenu';
import {
  SLASH_MENU_MAX_LIST_HEIGHT,
  getSlashMenuAnchorRect,
  getSlashMenuPosition,
} from './slashMenuPosition';

export interface SlashCommandSelection {
  item: CardDefinition;
  query: string;
}

export interface SlashCommandsOptions {
  /** Cards offered by the menu. Defaults to the registry. */
  items?: CardDefinition[];
  onRequestImageUpload?: () => void;
  onOpenImageUrlDialog?: () => void;
  onRequestVideoUpload?: () => void;
  onOpenVideoUrlDialog?: () => void;
}

type SuggestionRendererProps = SuggestionProps<CardDefinition, SlashCommandSelection>;

/**
 * Run a selected card. A typed parameter (`/image https://...`) reaches the
 * card only when the card accepts one.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function runSlashCard(
  card: CardDefinition,
  { editor, range, query }: { editor: Editor; range: Range; query: string },
): void {
  const { param } = parseSlashQuery(query);

  card.insert({
    editor,
    range,
    param: card.acceptsParam ? param : undefined,
  });
}

/**
 * True when a no-match query has moved on to a space, which is the signal to
 * close the menu and let the user keep typing plain text.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function shouldCloseSlashMenu(
  query: string,
  cards: CardDefinition[] = getCards(),
): boolean {
  return query.endsWith(' ') && filterCards(cards, query).length === 0;
}

function buildSuggestionRenderer() {
  let component: ReactRenderer<SlashMenuRef, SlashMenuProps> | null = null;
  let latestProps: SuggestionRendererProps | null = null;

  const computePlacement = (props: SuggestionRendererProps) => {
    const rect = getSlashMenuAnchorRect({
      editor: props.editor,
      range: props.range,
      clientRect: props.clientRect,
    });

    if (!rect) {
      return null;
    }

    return getSlashMenuPosition({
      anchorRect: rect,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
    });
  };

  // Placement never measures the menu (see slashMenuPosition.ts), so it is safe to apply
  // synchronously, including before the menu has painted its first frame.
  const applyPlacement = (placement: ReturnType<typeof getSlashMenuPosition>) => {
    if (!component) {
      return;
    }

    const style = component.element.style;
    style.position = 'fixed';
    style.left = `${placement.left}px`;
    style.top = placement.top === undefined ? 'auto' : `${placement.top}px`;
    style.bottom = placement.bottom === undefined ? 'auto' : `${placement.bottom}px`;
    style.zIndex = '80';
  };

  const updatePosition = (props: SuggestionRendererProps) => {
    latestProps = props;
    const placement = computePlacement(props);

    if (!component || !placement) {
      return;
    }

    component.updateProps({
      items: props.items,
      query: props.query,
      command: (item: CardDefinition, query: string) => props.command({ item, query }),
      listMaxHeight: placement.maxHeight,
    });
    applyPlacement(placement);
  };

  const reposition = () => {
    if (latestProps) {
      updatePosition(latestProps);
    }
  };

  return {
    onStart: (props: SuggestionRendererProps) => {
      latestProps = props;
      const placement = computePlacement(props);

      component = new ReactRenderer(SlashMenu, {
        editor: props.editor,
        props: {
          items: props.items,
          query: props.query,
          command: (item: CardDefinition, query: string) => props.command({ item, query }),
          listMaxHeight: placement?.maxHeight ?? SLASH_MENU_MAX_LIST_HEIGHT,
        },
      });

      document.body.appendChild(component.element);

      if (placement) {
        applyPlacement(placement);
      }

      window.addEventListener('resize', reposition);
      window.addEventListener('scroll', reposition, true);
    },

    onUpdate: (props: SuggestionRendererProps) => {
      updatePosition(props);
    },

    onKeyDown: (props: SuggestionKeyDownProps) => component?.ref?.onKeyDown(props) ?? false,

    onExit: () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      component?.destroy();
      component = null;
      latestProps = null;
    },
  };
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    slashCommands: {
      /** Insert a slash on its own line and open the menu, optionally after a block. */
      openSlashMenu: (position?: number) => ReturnType;
      requestImageUpload: () => ReturnType;
      openImageUrlDialog: () => ReturnType;
      requestVideoUpload: () => ReturnType;
      openVideoUrlDialog: () => ReturnType;
    };
  }
}

export const SlashCommands = Extension.create<SlashCommandsOptions>({
  name: 'slashCommands',

  addOptions() {
    return {
      items: getCards(),
      onRequestImageUpload: undefined,
      onOpenImageUrlDialog: undefined,
      onRequestVideoUpload: undefined,
      onOpenVideoUrlDialog: undefined,
    };
  },

  addCommands() {
    return {
      openSlashMenu:
        (position?: number) =>
        ({ chain, state }) => {
          if (typeof position !== 'number') {
            return chain().focus().insertContent('/').run();
          }

          const insertAt = Math.min(
            Math.max(0, position),
            Math.max(0, state.doc.content.size - 1),
          );
          const node = state.doc.nodeAt(insertAt);
          const after = node ? insertAt + node.nodeSize : state.doc.content.size;

          return chain()
            .focus()
            .insertContentAt(after, {
              type: 'paragraph',
              content: [{ type: 'text', text: '/' }],
            })
            .run();
        },
      requestImageUpload:
        () =>
        () => {
          this.options.onRequestImageUpload?.();
          return true;
        },
      openImageUrlDialog:
        () =>
        () => {
          this.options.onOpenImageUrlDialog?.();
          return true;
        },
      requestVideoUpload:
        () =>
        () => {
          this.options.onRequestVideoUpload?.();
          return true;
        },
      openVideoUrlDialog:
        () =>
        () => {
          this.options.onOpenVideoUrlDialog?.();
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const cards = this.options.items ?? getCards();

    return [
      Suggestion<CardDefinition, SlashCommandSelection>({
        editor: this.editor,
        char: '/',
        startOfLine: true,
        allowSpaces: true,
        items: ({ query }) =>
          groupCards(filterCards(cards, query)).flatMap((section) => section.items),
        shouldShow: ({ query }) => !shouldCloseSlashMenu(query, cards),
        command: ({ editor, range, props }) => {
          runSlashCard(props.item, { editor, range, query: props.query });
        },
        render: buildSuggestionRenderer,
      }),
    ];
  },
});
