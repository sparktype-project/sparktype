import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';

const rows = { value: { counts: { total: 7, cloud: 3, local: 4 }, accountStatus: 'signed-in' as const } };
const account = { value: { billing: { limits: { maxSites: 5 } } as { limits: { maxSites: number } } | null, remoteSites: [{}, {}, {}] as unknown[] | null, status: 'signed-in' } };

vi.mock('../useSiteRows', () => ({ useSiteRows: () => rows.value }));
vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: (selector: (s: typeof account.value) => unknown) => selector(account.value),
  cloudSiteCount: ({ remoteSites }: { remoteSites: unknown[] | null }) => remoteSites?.length ?? 0,
}));

import { SitesLayout } from '../SitesLayout';

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<SitesLayout />}>
          <Route path="/" element={<div>the page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SitesLayout', () => {
  test('shows the sidebar beside the page', () => {
    renderLayout();
    expect(screen.getByRole('navigation', { name: 'Sites' })).toBeInTheDocument();
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  test('feeds the sidebar the counts and the cloud usage', () => {
    renderLayout();
    expect(screen.getByText('3 of 5')).toBeInTheDocument();
  });

  test('has no meter when the plan limit is not known', () => {
    account.value = { ...account.value, billing: null };
    renderLayout();
    expect(screen.queryByText('Cloud sites')).toBeNull();
    account.value = { ...account.value, billing: { limits: { maxSites: 5 } } };
  });
});
