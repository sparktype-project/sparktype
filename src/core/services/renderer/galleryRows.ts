import { GALLERY_MAX_PER_ROW } from '@/components/editor/tiptap/cards/constants';

/**
 * Gallery row layout, shared by the editor and the renderer.
 *
 * Images fill rows left to right with at most `perRow` on a row, so the
 * remainder sits on the last row: 7 images become [3, 3, 1]. Rows are computed
 * from the image count at render time and never stored.
 *
 * This module is deliberately dependency-free (no React, no renderer imports)
 * so both sides can import it.
 */
export function galleryRows(count: number, perRow: number = GALLERY_MAX_PER_ROW): number[] {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const rowSize = Number.isFinite(perRow) ? Math.max(1, Math.floor(perRow)) : GALLERY_MAX_PER_ROW;
  const rows: number[] = [];

  let remaining = total;

  while (remaining > 0) {
    const row = Math.min(rowSize, remaining);
    rows.push(row);
    remaining -= row;
  }

  return rows;
}
