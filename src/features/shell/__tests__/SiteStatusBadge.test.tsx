import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  onlineState: vi.fn(),
  fixBilling: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/features/sites/useSiteOnlineState', () => ({ useSiteOnlineState: h.onlineState }));
vi.mock('@/features/sites/BillingBanner', () => ({ useFixBilling: () => h.fixBilling }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => h.navigate };
});

import { SiteStatusBadge } from '../SiteStatusBadge';

const onlineState = (over: Record<string, unknown> = {}) => ({
  kind: 'cloud',
  online: false,
  suspended: false,
  siteUrl: 'https://my-test-site.sparktype.site',
  goingOnline: false,
  ...over,
});

function renderBadge() {
  return render(<SiteStatusBadge siteId="s1" />);
}

describe('SiteStatusBadge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    h.onlineState.mockReset();
    h.fixBilling.mockReset();
    h.navigate.mockReset();
  });

  test('a local site shows no badge', () => {
    h.onlineState.mockReturnValue(onlineState({ kind: 'local', siteUrl: null }));
    const { container } = renderBadge();
    expect(container).toBeEmptyDOMElement();
  });

  test('a site whose state is unknown shows no badge', () => {
    h.onlineState.mockReturnValue(onlineState({ kind: 'unknown', siteUrl: null }));
    const { container } = renderBadge();
    expect(container).toBeEmptyDOMElement();
  });

  test('the offline badge opens the offline popover and takes the site online', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: false }));
    const user = userEvent.setup();
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Offline' }));

    expect(screen.getByText('Your site is offline')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Visitors see an offline page. Pages you publish go live once the site is online.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('my-test-site.sparktype.site')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Take site online' }));
    expect(h.navigate).toHaveBeenCalledWith('/sites/s1/publish/site');
  });

  test('the online badge opens the online popover and copies the address', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: true }));
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Online' }));

    expect(screen.getByText('Your site is online')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Visitors can see your published pages. Your changes go live within seconds.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(writeText).toHaveBeenCalledWith('https://my-test-site.sparktype.site');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  test('Copied returns to Copy address after two seconds', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: true }));
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Online' }));
    await user.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2_100));
    });

    expect(screen.getByRole('button', { name: 'Copy address' })).toBeInTheDocument();
  }, 10_000);

  test('a going-online site reads Online with the propagation message', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: true, goingOnline: true }));
    const user = userEvent.setup();
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Online' }));
    expect(screen.getByText('It can take a minute to show up everywhere.')).toBeInTheDocument();
  });

  test('the online popover opens the take-offline confirmation', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: true }));
    const user = userEvent.setup();
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Online' }));
    await user.click(screen.getByRole('button', { name: 'Take site offline' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Take your site offline?')).toBeInTheDocument();
    expect(h.navigate).not.toHaveBeenCalled();
  });

  test('the suspended badge opens the suspended popover and fixes billing', async () => {
    h.onlineState.mockReturnValue(onlineState({ online: false, suspended: true }));
    const user = userEvent.setup();
    renderBadge();

    await user.click(screen.getByRole('button', { name: 'Site status: Suspended' }));

    expect(screen.getByText('Your site is suspended')).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your last payment didn't go through, so your site is offline. Your pages are safe and keep syncing.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);
  });
});
