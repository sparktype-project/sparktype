import { act, renderHook, waitFor } from '@testing-library/react';

const getThumbnail = vi.fn();
const listeners = new Set<(id: string) => void>();

vi.mock('@/core/services/thumbnails/siteThumbnail.store', () => ({
  getThumbnail: (...a: unknown[]) => getThumbnail(...a),
}));
vi.mock('@/core/services/thumbnails/thumbnailQueue', () => ({
  onThumbnailChange: (fn: (id: string) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));

import { useSiteThumbnail } from '../useSiteThumbnail';

let counter = 0;
const created: string[] = [];
const revoked: string[] = [];

function stored(label: string) {
  return { blob: new Blob([label]), capturedAt: 1, contentHash: label };
}

describe('useSiteThumbnail', () => {
  beforeEach(() => {
    counter = 0;
    created.length = 0;
    revoked.length = 0;
    listeners.clear();
    getThumbnail.mockReset();
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:thumb-${++counter}`;
      created.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });
  });

  it('is null until a stored thumbnail loads, then a URL', async () => {
    getThumbnail.mockResolvedValue(stored('a'));
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
  });

  it('stays null when the site has no thumbnail', async () => {
    getThumbnail.mockResolvedValue(null);
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    await waitFor(() => expect(getThumbnail).toHaveBeenCalledWith('s1'));
    expect(result.current).toBeNull();
  });

  it('is null and reads nothing without a site id', () => {
    const { result } = renderHook(() => useSiteThumbnail(undefined));
    expect(result.current).toBeNull();
    expect(getThumbnail).not.toHaveBeenCalled();
  });

  it('updates when that site gets a new thumbnail, and revokes the old URL', async () => {
    getThumbnail.mockResolvedValueOnce(stored('a')).mockResolvedValueOnce(stored('b'));
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
    await act(async () => listeners.forEach((fn) => fn('s1')));
    await waitFor(() => expect(result.current).toBe('blob:thumb-2'));
    expect(revoked).toContain('blob:thumb-1');
  });

  it('ignores a new thumbnail for another site', async () => {
    getThumbnail.mockResolvedValue(stored('a'));
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
    await act(async () => listeners.forEach((fn) => fn('other')));
    expect(getThumbnail).toHaveBeenCalledTimes(1);
  });

  it('revokes its URL on unmount', async () => {
    getThumbnail.mockResolvedValue(stored('a'));
    const { result, unmount } = renderHook(() => useSiteThumbnail('s1'));
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
    unmount();
    expect(revoked).toContain('blob:thumb-1');
  });

  it('stays null, without an unhandled rejection, when the read fails', async () => {
    getThumbnail.mockRejectedValue(new Error('indexeddb broke'));
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    await waitFor(() => expect(getThumbnail).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current).toBeNull();
  });

  it('shows the newest thumbnail when an older read finishes last', async () => {
    let finishFirst: (v: unknown) => void = () => {};
    getThumbnail
      .mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce(stored('newer'));
    const { result } = renderHook(() => useSiteThumbnail('s1'));
    await act(async () => listeners.forEach((fn) => fn('s1')));
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
    await act(async () => finishFirst(stored('older')));
    expect(result.current).toBe('blob:thumb-1');
    expect(created).toHaveLength(1);
  });

  it('drops the old image at once when the site changes', async () => {
    getThumbnail.mockResolvedValueOnce(stored('a')).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(({ id }) => useSiteThumbnail(id), { initialProps: { id: 's1' } });
    await waitFor(() => expect(result.current).toBe('blob:thumb-1'));
    rerender({ id: 's2' });
    expect(result.current).toBeNull();
  });
});
