import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SecuritySettingsPage from '../SecurityPage';
import { createSiteFixture } from '@/test/support/siteFixtures';

const {
  getSiteByIdMock,
  getSiteAuthStatusMock,
  registerSiteAuthenticationMock,
  storeState,
} = vi.hoisted(() => ({
  getSiteByIdMock: vi.fn(),
  getSiteAuthStatusMock: vi.fn(),
  registerSiteAuthenticationMock: vi.fn(),
  storeState: {} as Record<string, unknown>,
}));

// Selector-aware store mock: the component reads one member per selector call.
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
    { getState: () => storeState }
  ),
}));

const protectedSite = createSiteFixture('basicSite', { siteId: 'settings-site' });
protectedSite.manifest.auth = {
  publicKey: 'pk-1',
  credentialId: 'cred-1',
  requiresAuth: true,
  userDisplayName: 'Site Owner',
  registeredAt: '2025-01-01T00:00:00.000Z',
};

function renderPage() {
  storeState.getSiteById = getSiteByIdMock;
  storeState.updateManifest = vi.fn();
  storeState.registerSiteAuthentication = registerSiteAuthenticationMock;
  storeState.removeSiteAuthentication = vi.fn();
  storeState.getSiteAuthStatus = getSiteAuthStatusMock;

  return render(
    <MemoryRouter initialEntries={['/sites/settings-site/settings/security']}>
      <Routes>
        <Route path="/sites/:siteId/settings/security" element={<SecuritySettingsPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('SecurityPage edit protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSiteByIdMock.mockReturnValue(protectedSite);
    getSiteAuthStatusMock.mockReturnValue({
      isPublic: false,
      requiresAuth: true,
      isAuthenticated: false,
    });
  });

  test('renders the protection controls', () => {
    renderPage();

    expect(
      screen.getByText('Require authentication to open this site in the editor')
    ).toBeInTheDocument();
    expect(screen.getByRole('switch')).toHaveAttribute('data-state', 'checked');
    expect(screen.getByText('Credential information')).toBeInTheDocument();
  });
});
