import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom does no layout, so Range has no client rects. ProseMirror and TipTap's bubble menu ask
// for them whenever the selection moves, which otherwise surfaces as an unhandled error.
if (typeof Range !== 'undefined') {
  const emptyRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= emptyRects;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(0, 0, 0, 0);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
