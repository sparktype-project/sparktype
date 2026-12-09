import { renderHook, waitFor } from '@testing-library/react';
import type { PublishHistoryEntry } from '@/core/services/publishing/history/publishHistory.service';

const { storeState, readHistoryMock } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  readHistoryMock: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/core/services/publishing/history/publishHistory.service', () => ({
  readPublishHistory: readHistoryMock,
}));

import { useSiteStatus } from '../useSiteStatus';

const success: PublishHistoryEntry = {
  id: 'a', kind: 'publish', startedAt: '2026-06-05T12:00:00Z', finishedAt: '2026-06-05T12:00:00Z',
  provider: 'zip', target: 'download', outcome: 'success', findings: { blocking: 0, warning: 0 }, log: [],
};

function setSite(baseUrl?: string) {
  storeState.getSiteById = () => ({ siteId: 's', manifest: { baseUrl } });
}

describe('useSiteStatus', () => {
  test('is loading until the history has been read', () => {
    setSite();
    readHistoryMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useSiteStatus('s'));
    expect(result.current).toEqual({ kind: 'loading', label: '', liveUrl: null });
  });

  test('a site that has never been published reads Not published', async () => {
    setSite('https://x.test');
    readHistoryMock.mockResolvedValue([]);
    const { result } = renderHook(() => useSiteStatus('s'));
    await waitFor(() => expect(result.current.kind).toBe('not-published'));
    expect(result.current).toEqual({ kind: 'not-published', label: 'Not published', liveUrl: null });
  });

  test('a published site with a base URL is live at that URL', async () => {
    setSite('https://x.test');
    readHistoryMock.mockResolvedValue([success]);
    const { result } = renderHook(() => useSiteStatus('s'));
    await waitFor(() => expect(result.current.kind).toBe('published'));
    expect(result.current).toEqual({ kind: 'published', label: 'Live', liveUrl: 'https://x.test' });
  });

  test('a published site without a base URL has no live URL', async () => {
    setSite();
    readHistoryMock.mockResolvedValue([success]);
    const { result } = renderHook(() => useSiteStatus('s'));
    await waitFor(() => expect(result.current.kind).toBe('published'));
    expect(result.current.liveUrl).toBeNull();
  });

  test('a failed history read counts as not published', async () => {
    setSite();
    readHistoryMock.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useSiteStatus('s'));
    await waitFor(() => expect(result.current.kind).toBe('not-published'));
  });
});
