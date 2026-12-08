import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { LayoutManifest } from '@/core/types';

const mocks = vi.hoisted(() => ({
  site: undefined as unknown,
  listeners: new Set<() => void>(),
  getAvailableLayouts: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', async () => {
  const React = await import('react');

  // A minimal external store so a selector re-runs when the "site" object is replaced.
  const useAppStore = (selector: (state: unknown) => unknown) =>
    React.useSyncExternalStore(
      (listener) => {
        mocks.listeners.add(listener);
        return () => mocks.listeners.delete(listener);
      },
      () => selector({ getSiteById: () => mocks.site }),
    );

  return { useAppStore };
});

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getAvailableLayouts: mocks.getAvailableLayouts,
}));

import LayoutSelector from '../LayoutSelector';

const layouts = [{ id: 'page', name: 'Standard page', layoutType: 'page' }] as LayoutManifest[];

describe('LayoutSelector', () => {
  const manifest = { theme: { name: 'default' } };
  const layoutFiles: unknown[] = [];
  const themeFiles: unknown[] = [];

  beforeEach(() => {
    mocks.getAvailableLayouts.mockReset();
    mocks.getAvailableLayouts.mockResolvedValue(layouts);
    mocks.site = { siteId: 's1', manifest, layoutFiles, themeFiles, contentFiles: [{ path: 'a' }] };
  });

  test('keeps the select on screen when the site object is replaced by an autosave', async () => {
    render(<LayoutSelector siteId="s1" selectedLayoutId="page" onChange={() => {}} />);
    await waitFor(() => expect(screen.getByText('Layout')).toBeInTheDocument());
    expect(mocks.getAvailableLayouts).toHaveBeenCalledTimes(1);

    // An autosave swaps in a new site object (new contentFiles) but the layout inputs are the
    // same references. The select must stay mounted, with no "Loading layouts..." flash.
    const seen: boolean[] = [];
    const observer = new MutationObserver(() =>
      seen.push(screen.queryByText('Loading layouts...') !== null),
    );
    observer.observe(document.body, { childList: true, subtree: true });

    await act(async () => {
      mocks.site = {
        siteId: 's1',
        manifest,
        layoutFiles,
        themeFiles,
        contentFiles: [{ path: 'a', content: 'changed' }],
      };
      mocks.listeners.forEach((listener) => listener());
    });
    observer.disconnect();

    expect(screen.queryByText('Loading layouts...')).not.toBeInTheDocument();
    expect(seen).not.toContain(true);
    expect(screen.getByText('Layout')).toBeInTheDocument();
    expect(mocks.getAvailableLayouts).toHaveBeenCalledTimes(1);
  });

  test('refreshes quietly, without a placeholder, when the manifest really changes', async () => {
    render(<LayoutSelector siteId="s1" selectedLayoutId="page" onChange={() => {}} />);
    await waitFor(() => expect(screen.getByText('Layout')).toBeInTheDocument());

    await act(async () => {
      mocks.site = {
        siteId: 's1',
        manifest: { theme: { name: 'other' } },
        layoutFiles,
        themeFiles,
        contentFiles: [],
      };
      mocks.listeners.forEach((listener) => listener());
    });

    expect(screen.queryByText('Loading layouts...')).not.toBeInTheDocument();
    expect(mocks.getAvailableLayouts).toHaveBeenCalledTimes(2);
  });
});
