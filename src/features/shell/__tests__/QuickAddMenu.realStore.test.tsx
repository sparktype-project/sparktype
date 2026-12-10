import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/core/state/useAppStore';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { QuickAddMenu } from '../QuickAddMenu';

describe('QuickAddMenu with the real store', () => {
  test('renders for a site whose manifest has no collections, without looping', () => {
    const site = createSiteFixture('collectionSite');
    delete (site.manifest as { collections?: unknown }).collections;
    useAppStore.setState({ sites: [site] } as never);
    render(<MemoryRouter><QuickAddMenu siteId={site.siteId} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();
  });
});
