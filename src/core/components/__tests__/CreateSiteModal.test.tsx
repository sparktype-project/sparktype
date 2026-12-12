import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CreateSiteModal from '../CreateSiteModal';

const {
  addSiteMock,
  registerSiteAuthenticationMock,
  toastSuccessMock,
  storeState,
} = vi.hoisted(() => ({
  addSiteMock: vi.fn(),
  registerSiteAuthenticationMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  storeState: {} as Record<string, unknown>,
}));

// Selector-aware store mock: the component reads one action per selector call.
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
    { getState: () => storeState }
  ),
}));

vi.mock('@/core/services/config/theme.service', () => ({
  getMergedThemeDataForForm: vi.fn(async () => ({ initialConfig: {} })),
}));

vi.mock('sonner', () => ({
  toast: {
    success: toastSuccessMock,
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

function renderModal() {
  storeState.addSite = addSiteMock;
  storeState.registerSiteAuthentication = registerSiteAuthenticationMock;

  return render(
    <MemoryRouter>
      <CreateSiteModal open onOpenChange={vi.fn()} />
    </MemoryRouter>
  );
}

describe('CreateSiteModal edit protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addSiteMock.mockResolvedValue(undefined);
  });

  test('offers the edit protection switch, off by default', () => {
    renderModal();

    expect(screen.getByText('Edit protection')).toBeInTheDocument();
    expect(document.getElementById('edit-protection')).toHaveAttribute('data-state', 'unchecked');
  });
});
