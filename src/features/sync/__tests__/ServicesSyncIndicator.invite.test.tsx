import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { ServicesSyncIndicator } from '../ServicesSyncIndicator';

const publicConfig = vi.hoisted(() => ({ signUp: 'open' as 'open' | 'invite' }));

vi.mock('@/core/services/sync/usePublicConfig', () => ({
  usePublicConfig: () => ({ signUp: publicConfig.signUp }),
}));

vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({
    resolveConflicts: vi.fn(),
  }),
  getServiceClient: () => ({ me: vi.fn(), listSites: vi.fn() }),
  getServiceBaseUrl: () => 'http://service.test',
}));

vi.mock('../ConflictDialog', () => ({
  ConflictDialog: ({ open }: { open: boolean }) =>
    open ? <div>Resolve conflicts</div> : null,
}));

vi.mock('../TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

function renderSignedOutIndicator() {
  useServicesSyncStore.setState({ statuses: { 'site-a': { status: 'signed-out' } } });
  return render(
    <MemoryRouter>
      <ServicesSyncIndicator siteId="site-a" />
    </MemoryRouter>,
  );
}

describe('ServicesSyncIndicator in invite mode', () => {
  beforeEach(() => {
    publicConfig.signUp = 'invite';
    useServicesSyncStore.setState({ statuses: {} });
    useAccountStore.setState({ ...initialAccountState, status: 'signed-out' });
  });

  test('opening a signed-out sync indicator shows coming soon and opens sign-in from I have an invite', async () => {
    const user = userEvent.setup();
    renderSignedOutIndicator();

    await user.click(screen.getByRole('button', { name: /Signed out/ }));

    expect(
      await screen.findByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });
});
