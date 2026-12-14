import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { SiteRow } from '../siteRows';

vi.mock('../useSiteThumbnail', () => ({ useSiteThumbnail: () => null }));

import { SiteGrid } from '../SiteGrid';

const actions = { open: true, visit: false, settings: false, downloadLocalCopy: false, moveToCloud: true, export: true, delete: true, takeOnline: false, takeOffline: false };
const row = (id: string, name: string): SiteRow => ({ key: `local:${id}`, kind: 'local', localSiteId: id, name, subline: '1 page', updatedText: '', actions });

const handlers = {
  onOpen: vi.fn(), onOpenRemote: vi.fn(), onVisit: vi.fn(), onSettings: vi.fn(), onDownloadLocalCopy: vi.fn(),
  onMoveToCloud: vi.fn(), onExport: vi.fn(), onDelete: vi.fn(), onTakeOnline: vi.fn(), onTakeOffline: vi.fn(), onFixBilling: vi.fn(),
};

describe('SiteGrid', () => {
  test('renders one card per row', () => {
    render(<SiteGrid rows={[row('a', 'Alpha'), row('b', 'Beta')]} loading={false} showOrigin {...handlers} />);
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Beta' })).toBeInTheDocument();
  });

  test('shows two skeleton cards while cloud sites load, after the sites it already has', () => {
    render(<SiteGrid rows={[row('a', 'Alpha')]} loading showOrigin {...handlers} />);
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getAllByTestId('site-card-skeleton')).toHaveLength(2);
  });

  test('shows no skeleton once loaded', () => {
    render(<SiteGrid rows={[row('a', 'Alpha')]} loading={false} showOrigin {...handlers} />);
    expect(screen.queryAllByTestId('site-card-skeleton')).toHaveLength(0);
  });

  test('is a list with one item per site', () => {
    render(<SiteGrid rows={[row('a', 'Alpha'), row('b', 'Beta')]} loading={false} showOrigin {...handlers} />);
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});
