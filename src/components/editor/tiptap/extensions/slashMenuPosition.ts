// src/components/editor/tiptap/extensions/slashMenuPosition.ts

/**
 * Placement geometry for the slash-command menu.
 *
 * This lives in its own module because `SlashCommands.tsx` exports a component, and React
 * Fast Refresh only works when such a module exports components and nothing else. Keeping the
 * pure geometry separate also makes it testable without mounting TipTap.
 */

import type { Editor, Range } from '@tiptap/core';

const SLASH_MENU_GAP = 8;
const SLASH_MENU_MARGIN = 16;
const SLASH_MENU_FALLBACK_WIDTH = 544;
/**
 * Everything in the menu that is not the scrolling list (border plus the `p-2` padding and the
 * list's own spacing). Measured in the browser: the menu is the list height plus 20px.
 */
export const SLASH_MENU_CHROME_HEIGHT = 20;
export const SLASH_MENU_MAX_LIST_HEIGHT = 520;
/** Below this much list room, the menu prefers the larger side instead of squeezing below. */
const SLASH_MENU_COMFORTABLE_LIST_HEIGHT = 200;

/**
 * Placement is computed from the trigger position and the viewport alone. It deliberately does
 * not measure the menu: TipTap's `ReactRenderer` paints on a microtask, so a measurement taken
 * right after creating or updating the menu sees stale (often empty) content and produces a
 * wrong, unbounded list height.
 */
export interface SlashMenuPositionInput {
  anchorRect: Pick<DOMRect, 'bottom' | 'left' | 'top'>;
  /** Measured menu width when known; the menu is a fixed `w-[34rem]`, so this is optional. */
  menuWidth?: number;
  viewport: {
    width: number;
    height: number;
  };
}

export interface SlashMenuPlacement {
  left: number;
  /** Max height of the scrolling list, never negative and never above the list cap. */
  maxHeight: number;
  placement: 'top' | 'bottom';
  /** Set when placed below the trigger (CSS `top`). */
  top?: number;
  /** Set when placed above the trigger (CSS `bottom`), so the menu grows upward. */
  bottom?: number;
}

export interface SlashMenuAnchorInput {
  editor: Editor;
  range: Range;
  clientRect?: (() => DOMRect | null) | null;
}

function isFiniteCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function getSlashMenuAnchorRect({
  editor,
  range,
  clientRect,
}: SlashMenuAnchorInput): Pick<DOMRect, 'bottom' | 'left' | 'top'> | null {
  try {
    const coords = editor.view.coordsAtPos(range.from);
    if (
      isFiniteCoordinate(coords.left) &&
      isFiniteCoordinate(coords.top) &&
      isFiniteCoordinate(coords.bottom)
    ) {
      return {
        left: coords.left,
        top: coords.top,
        bottom: coords.bottom,
      };
    }
  } catch {
    // Fall back to the suggestion rect if the current position is unavailable.
  }

  const rect = clientRect?.();
  if (
    rect &&
    isFiniteCoordinate(rect.left) &&
    isFiniteCoordinate(rect.top) &&
    isFiniteCoordinate(rect.bottom)
  ) {
    return rect;
  }

  return null;
}

export function getSlashMenuPosition({
  anchorRect,
  menuWidth,
  viewport,
}: SlashMenuPositionInput): SlashMenuPlacement {
  const width = menuWidth || SLASH_MENU_FALLBACK_WIDTH;
  const reserved = SLASH_MENU_MARGIN + SLASH_MENU_GAP + SLASH_MENU_CHROME_HEIGHT;
  const roomBelow = Math.max(0, viewport.height - anchorRect.bottom - reserved);
  const roomAbove = Math.max(0, anchorRect.top - reserved);

  const placeBelow = roomBelow >= SLASH_MENU_COMFORTABLE_LIST_HEIGHT || roomBelow >= roomAbove;
  const maxHeight = Math.min(SLASH_MENU_MAX_LIST_HEIGHT, placeBelow ? roomBelow : roomAbove);

  const left = Math.min(
    Math.max(anchorRect.left, SLASH_MENU_MARGIN),
    Math.max(SLASH_MENU_MARGIN, viewport.width - width - SLASH_MENU_MARGIN),
  );

  if (placeBelow) {
    return {
      left,
      maxHeight,
      placement: 'bottom',
      top: anchorRect.bottom + SLASH_MENU_GAP,
    };
  }

  return {
    left,
    maxHeight,
    placement: 'top',
    bottom: viewport.height - anchorRect.top + SLASH_MENU_GAP,
  };
}
