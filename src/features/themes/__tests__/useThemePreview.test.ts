import { renderHook, waitFor } from '@testing-library/react';

const { loadThemePreview } = vi.hoisted(() => ({ loadThemePreview: vi.fn() }));
vi.mock('@/core/services/themePreview', () => ({ loadThemePreview }));

import { useThemePreview } from '../useThemePreview';

const make = (url: string) => ({ palette: { swatches: [], background: '#fff', headingColor: '#000' }, thumbnailUrl: url, dispose: vi.fn() });

beforeEach(() => loadThemePreview.mockReset());

describe('useThemePreview', () => {
  test('is null while loading, then the preview', async () => {
    const preview = make('a');
    loadThemePreview.mockResolvedValue(preview);
    const { result } = renderHook(() => useThemePreview('s', 'sparksite'));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe(preview));
  });

  test('gives back the temporary address when the theme changes and when it unmounts', async () => {
    const first = make('a');
    const second = make('b');
    loadThemePreview.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { result, rerender, unmount } = renderHook(({ id }) => useThemePreview('s', id), { initialProps: { id: 'one' } });
    await waitFor(() => expect(result.current).toBe(first));
    rerender({ id: 'two' });
    await waitFor(() => expect(result.current).toBe(second));
    expect(first.dispose).toHaveBeenCalled();
    unmount();
    expect(second.dispose).toHaveBeenCalled();
  });

  test('a preview that arrives after the theme changed is discarded, not shown', async () => {
    let finish: (value: unknown) => void = () => {};
    const late = make('late');
    loadThemePreview.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce(make('now'));
    const { result, rerender } = renderHook(({ id }) => useThemePreview('s', id), { initialProps: { id: 'one' } });
    rerender({ id: 'two' });
    await waitFor(() => expect(result.current?.thumbnailUrl).toBe('now'));
    finish(late);
    await Promise.resolve();
    expect(result.current?.thumbnailUrl).toBe('now');
    expect(late.dispose).toHaveBeenCalled();
  });
});
