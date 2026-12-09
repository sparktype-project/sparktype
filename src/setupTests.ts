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

// jsdom lacks the pointer-capture and scroll APIs that Radix Select uses.
if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
}
