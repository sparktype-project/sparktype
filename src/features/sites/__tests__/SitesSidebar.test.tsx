import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, test } from 'vitest';
import { SitesSidebar } from '../SitesSidebar';

function renderSidebar(
  entry: string,
  props: Partial<React.ComponentProps<typeof SitesSidebar>> = {},
) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <SitesSidebar
        counts={{ all: 7, cloud: 3, local: 4 }}
        signedIn
        cloudUsage={{ used: 3, max: 5 }}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('SitesSidebar', () => {
  test('links the three filters to their addresses', () => {
    renderSidebar('/');
    const nav = screen.getByRole('navigation', { name: 'Sites' });
    expect(within(nav).getByRole('link', { name: /All sites/ })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: /Sparktype Cloud/ })).toHaveAttribute('href', '/?show=cloud');
    expect(within(nav).getByRole('link', { name: /On this device/ })).toHaveAttribute('href', '/?show=local');
  });

  test.each([
    ['/', 'All sites'],
    ['/?show=cloud', 'Sparktype Cloud'],
    ['/?show=local', 'On this device'],
    ['/?show=nonsense', 'All sites'],
  ])('at %s the current filter is %s', (entry, current) => {
    renderSidebar(entry);
    const links = within(screen.getByRole('navigation', { name: 'Sites' })).getAllByRole('link');
    const active = links.filter((link) => link.getAttribute('aria-current') === 'page');
    expect(active).toHaveLength(1);
    expect(active[0]).toHaveTextContent(current);
  });

  test('shows how many sites each filter holds', () => {
    renderSidebar('/');
    const nav = screen.getByRole('navigation', { name: 'Sites' });
    expect(within(within(nav).getByRole('link', { name: /All sites/ })).getByText('7')).toBeInTheDocument();
    expect(within(within(nav).getByRole('link', { name: /Sparktype Cloud/ })).getByText('3')).toBeInTheDocument();
    expect(within(within(nav).getByRole('link', { name: /On this device/ })).getByText('4')).toBeInTheDocument();
  });

  test('leaves out the cloud count when signed out', () => {
    renderSidebar('/', { signedIn: false, cloudUsage: null });
    const cloud = within(screen.getByRole('navigation', { name: 'Sites' })).getByRole('link', { name: /Sparktype Cloud/ });
    expect(within(cloud).queryByText('3')).toBeNull();
  });

  test('shows the cloud sites meter with its numbers', () => {
    renderSidebar('/');
    expect(screen.getByText('Cloud sites')).toBeInTheDocument();
    expect(screen.getByText('3 of 5')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Cloud sites' })).toHaveAttribute('aria-valuenow', '3');
  });

  test('hides the meter when the usage is not known', () => {
    renderSidebar('/', { cloudUsage: null });
    expect(screen.queryByText('Cloud sites')).toBeNull();
  });

  test('the brand links to the list', () => {
    renderSidebar('/?show=cloud');
    expect(screen.getByRole('link', { name: 'Sparktype' })).toHaveAttribute('href', '/');
  });
});
