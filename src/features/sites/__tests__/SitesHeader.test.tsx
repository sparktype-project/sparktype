import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { SitesHeader, type SitesHeaderProps } from '../SitesHeader';

function setup(over: Partial<SitesHeaderProps> = {}) {
  const props: SitesHeaderProps = {
    query: '',
    onQueryChange: vi.fn(),
    showSearch: true,
    signedIn: true,
    accountEmail: 'alex.rivera@example.com',
    cloudUsage: '3 of 5 cloud sites',
    importDisabled: false,
    onUploadZip: vi.fn(),
    onImportGitHub: vi.fn(),
    onImportUrl: vi.fn(),
    onCreate: vi.fn(),
    onSignIn: vi.fn(),
    onAccount: vi.fn(),
    onBilling: vi.fn(),
    onSignOut: vi.fn(),
    ...over,
  };
  render(<SitesHeader {...props} />);
  return props;
}

describe('SitesHeader', () => {
  test('Create site calls back', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Create site' }));
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });

  test('shows the search field only when asked, and reports typing', async () => {
    const props = setup();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search sites' }), 'a');
    expect(props.onQueryChange).toHaveBeenCalledWith('a');
  });

  test('has no search field when there is nothing to search', () => {
    setup({ showSearch: false });
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  test('Escape clears a search', async () => {
    const props = setup({ query: 'abc' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search sites' }), '{Escape}');
    expect(props.onQueryChange).toHaveBeenCalledWith('');
  });

  test('Import lists the three ways in and calls the matching handler', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Upload ZIP file', 'Import from GitHub repo', 'Import from URL',
    ]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Import from URL' }));
    expect(props.onImportUrl).toHaveBeenCalledTimes(1);
  });

  test('Import is disabled while an import runs', () => {
    setup({ importDisabled: true });
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  test('signed in: the account menu shows the email, usage and its three actions', async () => {
    const props = setup();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /alex\.rivera@example\.com/ }));
    expect(screen.getByText('3 of 5 cloud sites')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Billing' }));
    expect(props.onBilling).toHaveBeenCalledTimes(1);
  });

  test('signed in: Sign out and Account call back', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /alex\.rivera@example\.com/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: /alex\.rivera@example\.com/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Account' }));
    expect(props.onAccount).toHaveBeenCalledTimes(1);
  });

  test('signed out: Sign in replaces the account menu', async () => {
    const props = setup({ signedIn: false, accountEmail: null, cloudUsage: null });
    expect(screen.queryByRole('button', { name: /alex/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(props.onSignIn).toHaveBeenCalledTimes(1);
  });
});
