import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { setPublicConfigClient } from '@/core/services/sync/publicConfigClient';
import { SignInDialog } from '../SignInDialog';

vi.mock('../TurnstileWidget', () => ({
  TurnstileWidget: () => null,
}));

describe('SignInDialog when the public config cannot be loaded', () => {
  beforeEach(() => {
    useAccountStore.setState({ ...initialAccountState, status: 'signed-out' });
    setPublicConfigClient({
      getPublicConfig: async () => {
        throw new Error('offline');
      },
    });
  });

  afterEach(() => {
    setPublicConfigClient(null);
  });

  test('fails closed to the coming-soon state', async () => {
    render(<SignInDialog open onOpenChange={vi.fn()} />);

    expect(
      await screen.findByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });
});
