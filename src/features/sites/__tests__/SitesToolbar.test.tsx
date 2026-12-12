import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { SitesToolbar } from '../SitesToolbar';

function renderToolbar(overrides: Partial<Parameters<typeof SitesToolbar>[0]> = {}) {
  const props = {
    filter: 'all' as const,
    onFilterChange: vi.fn(),
    query: '',
    onQueryChange: vi.fn(),
    hasCloudRows: true,
    totalRows: 5,
    ...overrides,
  };

  return { ...props, ...render(<SitesToolbar {...props} />) };
}

describe('SitesToolbar', () => {
  test('renders nothing when there are no cloud rows and fewer than five sites', () => {
    const { container } = renderToolbar({ hasCloudRows: false, totalRows: 4 });
    expect(container).toBeEmptyDOMElement();
  });

  test('shows the filter pills only when a cloud row exists', () => {
    renderToolbar({ hasCloudRows: false, totalRows: 5 });

    expect(screen.queryByRole('group', { name: 'Filter sites' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search sites' })).toBeInTheDocument();
  });

  test('shows search only from five rows upwards', () => {
    renderToolbar({ hasCloudRows: true, totalRows: 4 });

    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Search sites' })).not.toBeInTheDocument();
  });

  test('marks the active filter with aria-pressed and changes it', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    renderToolbar({ filter: 'all', onFilterChange });

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Cloud' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'On this device' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    await user.click(screen.getByRole('button', { name: 'Cloud' }));
    expect(onFilterChange).toHaveBeenCalledWith('cloud');

    await user.click(screen.getByRole('button', { name: 'On this device' }));
    expect(onFilterChange).toHaveBeenCalledWith('local');
  });

  test('accepts typing and clears the query on Escape', async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    const { rerender } = render(
      <SitesToolbar
        filter="all"
        onFilterChange={vi.fn()}
        query=""
        onQueryChange={onQueryChange}
        hasCloudRows
        totalRows={5}
      />,
    );

    await user.type(screen.getByRole('searchbox', { name: 'Search sites' }), 'harb');
    expect(onQueryChange).toHaveBeenCalled();

    rerender(
      <SitesToolbar
        filter="all"
        onFilterChange={vi.fn()}
        query="harb"
        onQueryChange={onQueryChange}
        hasCloudRows
        totalRows={5}
      />,
    );
    onQueryChange.mockClear();

    await user.keyboard('{Escape}');
    expect(onQueryChange).toHaveBeenCalledWith('');
  });

  test('Escape in an empty search does nothing', async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    renderToolbar({ query: '', onQueryChange, totalRows: 5 });

    await user.click(screen.getByRole('searchbox', { name: 'Search sites' }));
    await user.keyboard('{Escape}');
    expect(onQueryChange).not.toHaveBeenCalled();
  });
});
