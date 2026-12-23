import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useAppStore } from '@/core/state/useAppStore';
import SiteViewer from '../SiteViewer';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderViewer(entry = '/sites/s1/view') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/sites/:siteId/view/*"
          element={
            <>
              <SiteViewer />
              <LocationProbe />
            </>
          }
        />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SiteViewer message listener', () => {
  beforeEach(() => {
    useAppStore.setState({ sites: [] } as never);
  });

  test('accepts a navigation message from its own iframe within the site view routes', async () => {
    renderViewer();
    const iframe = (await screen.findByTitle('Site Preview')) as HTMLIFrameElement;

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'SIGNUM_NAVIGATE', path: '/sites/s1/view/about' },
          origin: 'null',
          source: iframe.contentWindow,
        }),
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/sites/s1/view/about'),
    );
  });

  test('ignores a message from another window even when the path is a view route', async () => {
    renderViewer();
    await screen.findByTitle('Site Preview');

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'SIGNUM_NAVIGATE', path: '/sites/s1/view/about' },
          origin: window.location.origin,
          source: window,
        }),
      );
    });

    expect(screen.getByTestId('location')).toHaveTextContent(/^\/sites\/s1\/view$/);
  });

  test.each([
    '/sites/s2/view/about',
    '/sites/s1/edit',
    '/sites/s1/view-other/about',
    '/sites/s1/view/../edit',
    'https://evil.example/sites/s1/view/about',
    'about',
  ])('does not navigate to %s', async (path) => {
    renderViewer();
    const iframe = (await screen.findByTitle('Site Preview')) as HTMLIFrameElement;

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'SIGNUM_NAVIGATE', path },
          origin: 'null',
          source: iframe.contentWindow,
        }),
      );
    });

    expect(screen.getByTestId('location')).toHaveTextContent(/^\/sites\/s1\/view$/);
  });
});

describe('SiteViewer preview sandbox', () => {
  test('never grants the preview the app origin, in development either', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    try {
      renderViewer();
      const iframe = await screen.findByTitle('Site Preview');
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
