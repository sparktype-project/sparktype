import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { SuggestionKeyDownProps } from '@tiptap/suggestion';
import { groupCards, type CardDefinition } from '../cards/cardRegistry';

export type SlashMenuSelection = (item: CardDefinition, query: string) => void;

export interface SlashMenuProps {
  items: CardDefinition[];
  query: string;
  command: SlashMenuSelection;
  listMaxHeight?: number;
}

export interface SlashMenuRef {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
}

/**
 * The slash menu list. Groups and descriptions come from the card registry, so
 * adding a card adds it here without touching this component.
 */
export const SlashMenu = forwardRef<SlashMenuRef, SlashMenuProps>(function SlashMenu(
  { items, query, command, listMaxHeight },
  ref,
) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const orderedItems = groupCards(items).flatMap((section) => section.items);
  const groups = groupCards(orderedItems);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, items]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(
      `[data-slash-index="${selectedIndex}"]`,
    );
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndex]);

  const selectItem = (index: number) => {
    const item = orderedItems[index];

    if (item) {
      command(item, query);
    }
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (orderedItems.length === 0) {
        return false;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((selectedIndex + orderedItems.length - 1) % orderedItems.length);
        return true;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((selectedIndex + 1) % orderedItems.length);
        return true;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        selectItem(selectedIndex);
        return true;
      }

      return false;
    },
  }));

  if (orderedItems.length === 0) {
    return (
      <div className="w-72 rounded-xl border bg-popover p-2 text-sm text-muted-foreground shadow-xl">
        No results
      </div>
    );
  }

  return (
    <div className="w-72 overflow-hidden rounded-xl border bg-popover p-2 shadow-xl">
      <div
        ref={listRef}
        data-slash-menu-list="true"
        className="overflow-y-auto"
        style={listMaxHeight !== undefined ? { maxHeight: `${listMaxHeight}px` } : undefined}
      >
        {groups.map((section) => (
          <div key={section.group} className="pb-1">
            <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {section.label}
            </div>
            {section.items.map((item) => {
              const index = orderedItems.indexOf(item);
              const selected = index === selectedIndex;

              return (
                <button
                  key={item.id}
                  type="button"
                  data-slash-index={index}
                  aria-selected={selected}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                    selected ? 'bg-accent text-accent-foreground' : 'text-foreground'
                  }`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectItem(index);
                  }}
                >
                  <span className="shrink-0 text-muted-foreground">{item.icon}</span>
                  <span className="min-w-0">
                    <span className="block truncate">{item.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
});
