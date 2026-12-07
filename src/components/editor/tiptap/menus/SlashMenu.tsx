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
/**
 * The menu flows down two columns, so keyboard movement follows screen position: Up/Down stay
 * in the current column, Left/Right jump to the closest item in the neighbouring column.
 * Returns null when there is nothing in that direction.
 */
function findNeighbour(
  list: HTMLElement | null,
  selectedIndex: number,
  axis: 'vertical' | 'horizontal',
  direction: 1 | -1,
): number | null {
  if (!list) return null;
  const buttons = Array.from(list.querySelectorAll<HTMLElement>('[data-slash-index]'));
  const current = buttons.find((b) => Number(b.dataset.slashIndex) === selectedIndex);
  if (!current) return null;
  const from = current.getBoundingClientRect();
  let best: { index: number; primary: number; secondary: number } | null = null;
  for (const button of buttons) {
    const rect = button.getBoundingClientRect();
    const dx = (rect.left - from.left) * direction;
    const dy = (rect.top - from.top) * direction;
    const sameColumn = Math.abs(rect.left - from.left) < 20;
    if (axis === 'vertical' ? !sameColumn || dy <= 1 : sameColumn || dx <= 0) {
      continue;
    }
    const primary = axis === 'vertical' ? dy : dx;
    const secondary = Math.abs(axis === 'vertical' ? 0 : rect.top - from.top);
    if (
      !best ||
      primary < best.primary - 1 ||
      (Math.abs(primary - best.primary) <= 1 && secondary < best.secondary)
    ) {
      best = { index: Number(button.dataset.slashIndex), primary, secondary };
    }
  }
  return best ? best.index : null;
}

export const SlashMenu = forwardRef<SlashMenuRef, SlashMenuProps>(function SlashMenu(
  { items, query, command, listMaxHeight },
  ref,
) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [moreBelow, setMoreBelow] = useState(false);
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

  const updateMoreBelow = () => {
    const list = listRef.current;
    if (list) setMoreBelow(list.scrollHeight - list.scrollTop - list.clientHeight > 4);
  };

  useEffect(updateMoreBelow, [items, listMaxHeight]);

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

      const move = (key: string) => {
        const count = orderedItems.length;
        const direction = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
        const axis = key === 'ArrowUp' || key === 'ArrowDown' ? 'vertical' : 'horizontal';
        const target = findNeighbour(listRef.current, selectedIndex, axis, direction);
        if (target !== null) return target;
        // Past the end of a column: continue in reading order, wrapping at the ends.
        if (axis === 'vertical') {
          return (selectedIndex + direction + count) % count;
        }
        return selectedIndex;
      };

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        setSelectedIndex(move(event.key));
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
    <div className="w-[34rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-popover p-2 shadow-xl">
      <div
        ref={listRef}
        data-slash-menu-list="true"
        className="overflow-y-auto"
        onScroll={updateMoreBelow}
        style={listMaxHeight !== undefined ? { maxHeight: `${listMaxHeight}px` } : undefined}
      >
        <div className="columns-2 gap-x-2">
          {groups.map((section) => (
            <div key={section.group} className="break-inside-avoid pb-1">
              <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {section.label}
              </div>
              <div>
                {section.items.map((item) => {
                  const index = orderedItems.indexOf(item);
                  const selected = index === selectedIndex;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-slash-index={index}
                      aria-selected={selected}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm ${
                        selected ? 'bg-accent text-accent-foreground' : 'text-foreground'
                      }`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectItem(index);
                      }}
                    >
                      <span className="shrink-0 text-muted-foreground">{item.icon}</span>
                      <span className="min-w-0 truncate" title={item.description}>
                        {item.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {moreBelow && (
        <div
          aria-hidden="true"
          data-slash-menu-more="true"
          className="pointer-events-none -mt-8 h-8 rounded-b-lg bg-gradient-to-t from-popover to-transparent"
        />
      )}
    </div>
  );
});
