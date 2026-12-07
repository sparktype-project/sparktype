import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { SuggestionKeyDownProps } from "@tiptap/suggestion";
import { groupCards, type CardDefinition } from "../cards/cardRegistry";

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
 * Finds the item directly above or below the selected one by screen position, so keyboard
 * movement follows the two-column grid across section boundaries. Returns null at the edge.
 */
function findVerticalNeighbour(
  list: HTMLElement | null,
  selectedIndex: number,
  direction: 1 | -1,
): number | null {
  if (!list) return null;
  const buttons = Array.from(
    list.querySelectorAll<HTMLElement>("[data-slash-index]"),
  );
  const current = buttons.find(
    (b) => Number(b.dataset.slashIndex) === selectedIndex,
  );
  if (!current) return null;
  const from = current.getBoundingClientRect();
  let best: { index: number; dy: number; dx: number } | null = null;
  for (const button of buttons) {
    const rect = button.getBoundingClientRect();
    const dy = (rect.top - from.top) * direction;
    if (dy <= 1) continue;
    const dx = Math.abs(rect.left - from.left);
    if (
      !best ||
      dy < best.dy - 1 ||
      (Math.abs(dy - best.dy) <= 1 && dx < best.dx)
    ) {
      best = { index: Number(button.dataset.slashIndex), dy, dx };
    }
  }
  return best ? best.index : null;
}

export const SlashMenu = forwardRef<SlashMenuRef, SlashMenuProps>(
  function SlashMenu({ items, query, command, listMaxHeight }, ref) {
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
      active?.scrollIntoView?.({ block: "nearest" });
    }, [selectedIndex]);

    const updateMoreBelow = () => {
      const list = listRef.current;
      if (list)
        setMoreBelow(
          list.scrollHeight - list.scrollTop - list.clientHeight > 4,
        );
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
          if (key === "ArrowLeft") return (selectedIndex + count - 1) % count;
          if (key === "ArrowRight") return (selectedIndex + 1) % count;
          const direction = key === "ArrowDown" ? 1 : -1;
          const target = findVerticalNeighbour(
            listRef.current,
            selectedIndex,
            direction,
          );
          if (target !== null) return target;
          // No item above or below: wrap to the opposite end, keeping the column when possible.
          return direction === 1 ? 0 : count - 1;
        };

        if (
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
            event.key,
          )
        ) {
          event.preventDefault();
          setSelectedIndex(move(event.key));
          return true;
        }

        if (event.key === "Enter") {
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
          style={
            listMaxHeight !== undefined
              ? { maxHeight: `${listMaxHeight}px` }
              : undefined
          }
        >
          {groups.map((section) => (
            <div key={section.group} className="pb-1">
              <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {section.label}
              </div>
              <div className="grid grid-cols-2 gap-x-1">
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
                        selected
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground"
                      }`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectItem(index);
                      }}
                    >
                      <span className="shrink-0 text-muted-foreground">
                        {item.icon}
                      </span>
                      <span
                        className="min-w-0 truncate"
                        title={item.description}
                      >
                        {item.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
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
  },
);
