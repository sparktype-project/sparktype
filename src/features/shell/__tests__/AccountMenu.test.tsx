import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { meMock } = vi.hoisted(() => ({ meMock: vi.fn() }));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({ me: meMock }),
}));
vi.mock('@/features/sync/SignInDialog', () => ({
  SignInDialog: ({ open }: { open: boolean }) => (open ? <div>Sign in dialog</div> : null),
}));

import { AccountMenu } from '../AccountMenu';

function renderMenu() {
  render(
    <MemoryRouter>
      <AccountMenu siteId="s1" />
    </MemoryRouter>,
  );
}

describe('AccountMenu', () => {
  beforeEach(() => {
    meMock.mockReset();
  });

  test('asks nothing until the menu opens', () => {
    renderMenu();
    expect(meMock).not.toHaveBeenCalled();
  });

  test('signed in shows the email and a link to the Publishing settings', async () => {
    meMock.mockResolvedValue({ id: 'u1', email: 'a@b.test' });
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(await screen.findByText('a@b.test')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sparktype Cloud' })).toHaveAttribute('href', '/sites/s1/settings/publishing');
  });

  test('signed out, or a failing request, offers Sign in without an error', async () => {
    meMock.mockImplementation(() => Promise.reject(new Error('offline')));
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Account' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Sign in dialog')).toBeInTheDocument();
  });
});
