import { describe, expect, test, vi } from 'vitest';
import {
  SLASH_MENU_CHROME_HEIGHT,
  SLASH_MENU_MAX_LIST_HEIGHT,
  getSlashMenuAnchorRect,
  getSlashMenuPosition,
} from '../extensions/slashMenuPosition';

describe('getSlashMenuAnchorRect', () => {
  test('prefers editor coordinates so the menu stays attached to the slash position', () => {
    const editor = {
      view: {
        coordsAtPos: vi.fn(() => ({
          left: 312,
          top: 240,
          bottom: 264,
        })),
      },
    };

    const anchorRect = getSlashMenuAnchorRect({
      editor: editor as never,
      range: { from: 18, to: 19 },
      clientRect: () =>
        ({
          left: 0,
          top: 0,
          bottom: 0,
        }) as DOMRect,
    });

    expect(editor.view.coordsAtPos).toHaveBeenCalledWith(18);
    expect(anchorRect).toEqual({
      left: 312,
      top: 240,
      bottom: 264,
    });
  });

  test('falls back to the suggestion client rect when editor coordinates are unavailable', () => {
    const anchorRect = getSlashMenuAnchorRect({
      editor: {
        view: {
          coordsAtPos: () => {
            throw new Error('missing position');
          },
        },
      } as never,
      range: { from: 3, to: 4 },
      clientRect: () =>
        ({
          left: 144,
          top: 188,
          bottom: 212,
        }) as DOMRect,
    });

    expect(anchorRect).toEqual({
      left: 144,
      top: 188,
      bottom: 212,
    });
  });
});

describe('getSlashMenuPosition', () => {
  const viewport = { width: 1280, height: 900 };

  test('places the menu below the trigger when there is plenty of room', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 120, bottom: 144, left: 80 },
      viewport,
    });

    expect(position.placement).toBe('bottom');
    expect(position.top).toBe(152);
    expect(position.bottom).toBeUndefined();
    expect(position.left).toBe(80);
    expect(position.maxHeight).toBe(SLASH_MENU_MAX_LIST_HEIGHT);
  });

  test('flips above the trigger near the bottom and anchors by its bottom edge', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 760, bottom: 784, left: 120 },
      viewport,
    });

    expect(position.placement).toBe('top');
    // Anchoring by `bottom` means the menu grows upward without knowing its own height.
    expect(position.bottom).toBe(148);
    expect(position.top).toBeUndefined();
    expect(position.maxHeight).toBe(SLASH_MENU_MAX_LIST_HEIGHT);
  });

  test('never lets a tall list leave the viewport in a short window', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 250, bottom: 274, left: 24 },
      viewport: { width: 600, height: 420 },
    });

    expect(position.placement).toBe('top');
    // Room above = anchor top (250) minus margin (16), gap (8) and the menu's non-list height.
    expect(position.maxHeight).toBe(250 - 16 - 8 - SLASH_MENU_CHROME_HEIGHT);

    // Top edge of the menu = viewport height - bottom offset - (list + chrome) must stay on screen.
    const menuHeight = position.maxHeight + SLASH_MENU_CHROME_HEIGHT;
    const topEdge = 420 - (position.bottom ?? 0) - menuHeight;
    expect(topEdge).toBeGreaterThanOrEqual(16);
  });

  test('keeps the menu below, with a bounded list, when below has more room than above', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 60, bottom: 84, left: 40 },
      viewport: { width: 600, height: 300 },
    });

    expect(position.placement).toBe('bottom');
    const menuHeight = position.maxHeight + SLASH_MENU_CHROME_HEIGHT;
    expect((position.top ?? 0) + menuHeight).toBeLessThanOrEqual(300 - 16);
  });

  test('returns a non-negative height when neither side has room', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 90, bottom: 114, left: 10 },
      viewport: { width: 600, height: 200 },
    });

    expect(position.maxHeight).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(position.maxHeight)).toBe(true);
  });

  test('clamps horizontally using the fallback width when the menu is not measured', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 120, bottom: 144, left: 1180 },
      viewport,
    });

    expect(position.left).toBe(1280 - 544 - 16);
  });

  test('clamps horizontally using a measured width when given', () => {
    const position = getSlashMenuPosition({
      anchorRect: { top: 120, bottom: 144, left: 1180 },
      menuWidth: 320,
      viewport,
    });

    expect(position.left).toBe(944);
  });
});
