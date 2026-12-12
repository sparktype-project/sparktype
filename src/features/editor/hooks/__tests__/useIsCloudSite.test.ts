import { renderHook } from '@testing-library/react';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useIsCloudSite } from '../useIsCloudSite';

vi.mock('@/features/sites/useSiteOnlineState', () => ({
  useSiteOnlineState: vi.fn(),
}));

const mockState = vi.mocked(useSiteOnlineState);

function state(kind: 'local' | 'cloud' | 'unknown') {
  return { kind, online: false, suspended: false, siteUrl: null, goingOnline: false };
}

describe('useIsCloudSite', () => {
  test('is true only when the site row says cloud', () => {
    mockState.mockReturnValue(state('cloud'));
    expect(renderHook(() => useIsCloudSite('s1')).result.current).toBe(true);

    mockState.mockReturnValue(state('local'));
    expect(renderHook(() => useIsCloudSite('s1')).result.current).toBe(false);

    mockState.mockReturnValue(state('unknown'));
    expect(renderHook(() => useIsCloudSite('s1')).result.current).toBe(false);
  });
});
