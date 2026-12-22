import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { createFakeServiceClient, type FakeServiceClient } from '@/core/services/sync/__tests__/fakeServiceClient';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';
import type { SiteOnlineState } from '@/features/sites/useSiteOnlineState';
import {
  SITE_NOT_READY,
  SITE_ONLINE_FAILED,
  SITE_ONLINE_VERIFY_REQUIRED,
  SITE_SUSPENDED,
} from '../messages';

const h = vi.hoisted(() => ({
  site: null as unknown as LocalSiteData,
  findings: [] as PrePublishFinding[],
  online: null as unknown as SiteOnlineState,
  remoteSiteId: null as string | null,
  client: null as unknown as FakeServiceClient,
  loadSite: vi.fn(async () => undefined),
  updateContentFileOnly: vi.fn<(siteId: string, file: ParsedMarkdownFile) => Promise<void>>(),
  setAsHomepage: vi.fn<(siteId: string, path: string) => Promise<void>>(),
  toastSuccess: vi.fn(),
  fixBilling: vi.fn(async () => undefined),
  signUp: 'open' as 'open' | 'invite',
}));

vi.mock('@/core/state/useAppStore', () => {
  const store = {
    getSiteById: () => h.site,
    loadSite: (...args: unknown[]) => h.loadSite(...(args as [])),
    updateContentFileOnly: (...args: unknown[]) =>
      h.updateContentFileOnly(args[0] as string, args[1] as ParsedMarkdownFile),
    setAsHomepage: (...args: unknown[]) => h.setAsHomepage(args[0] as string, args[1] as string),
    getApplicableTagGroups: () => h.site?.manifest.tagGroups ?? [],
  };
  const useAppStore = Object.assign(
    (selector: (state: typeof store) => unknown) => selector(store),
    { getState: () => store },
  );
  return { useAppStore };
});

vi.mock('@/core/services/publishing/checks/runPrePublishChecks', () => ({
  runPrePublishChecks: async () => h.findings,
}));

vi.mock('@/features/sites/useSiteOnlineState', () => ({
  useSiteOnlineState: () => h.online,
}));

vi.mock('@/features/publishing/useRemoteSite', () => ({
  useRemoteSite: () => ({
    loading: false,
    remoteSiteId: h.remoteSiteId,
    remote: h.online.siteUrl ? { id: h.remoteSiteId, url: h.online.siteUrl } : null,
  }),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => h.client,
}));

vi.mock('@/features/sites/BillingBanner', () => ({
  useFixBilling: () => h.fixBilling,
}));

vi.mock('sonner', () => ({
  toast: { success: h.toastSuccess, error: vi.fn() },
}));

vi.mock('@/core/services/thumbnails/thumbnailQueue', () => ({ requestThumbnail: (...a: unknown[]) => requestThumbnailSpy(...a), cancelThumbnail: vi.fn() }));

vi.mock('@/core/services/sync/usePublicConfig', () => ({
  usePublicConfig: () => ({ signUp: h.signUp }),
}));

vi.mock('@/features/sync/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));
const requestThumbnailSpy = vi.fn();

import PublishSiteFlow from '../PublishSiteFlow';

const CLOUD_OFFLINE: SiteOnlineState = {
  kind: 'cloud',
  online: false,
  suspended: false,
  siteUrl: 'https://test.sparktype.site',
  goingOnline: false,
};

function file(
  path: string,
  frontmatter: Record<string, unknown> = {},
): ParsedMarkdownFile {
  const slug = path.replace(/^content\//, '').replace(/\.md$/, '');
  return {
    slug,
    path,
    content: 'Body',
    frontmatter: { title: path.split('/').pop()!.replace('.md', ''), layout: 'page', ...frontmatter },
  } as ParsedMarkdownFile;
}

interface SiteOptions {
  homepage?: Record<string, unknown>;
  /** Extra published pages by path and title. */
  pages?: Array<{ path: string; title: string }>;
  draft?: boolean;
}

function makeSite({ homepage = { title: 'Home', homepage: true }, pages = [], draft = false }: SiteOptions = {}): LocalSiteData {
  const extra = pages.map(({ path, title }) => file(path, { title, published: true }));
  const structure = [
    { type: 'page', title: 'Home', path: 'content/home.md', slug: 'home', navOrder: 0 },
    ...pages.map((page, index) => ({
      type: 'page',
      title: page.title,
      path: page.path,
      slug: page.path.replace(/^content\//, '').replace(/\.md$/, ''),
      navOrder: index + 1,
    })),
  ];
  if (draft) {
    structure.push({
      type: 'page',
      title: 'Draft page',
      path: 'content/draft.md',
      slug: 'draft',
      navOrder: structure.length,
    } as never);
  }

  return {
    siteId: 's1',
    manifest: {
      siteId: 's1',
      title: 'Test site',
      description: '',
      generatorVersion: '1',
      theme: {} as never,
      structure,
    } as never,
    contentFiles: [
      file('content/home.md', homepage),
      ...extra,
      ...(draft ? [file('content/draft.md', { title: 'Draft page', published: false })] : []),
    ],
    layoutFiles: [],
    themeFiles: [],
    secrets: {},
  } as unknown as LocalSiteData;
}

const HOMEPAGE_DRAFT_FINDING: PrePublishFinding = {
  id: 'homepage-unpublished:content/home.md',
  severity: 'blocking',
  message: 'The homepage "Home" is unpublished.',
  path: 'content/home.md',
  fixHref: '/sites/s1/edit/content/home',
};

function descriptionFinding(path: string): PrePublishFinding {
  return {
    id: `empty-description:${path}`,
    severity: 'warning',
    message: `${path} has no description.`,
    path,
    fixHref: '/sites/s1/pages',
  };
}

function renderFlow() {
  return render(
    <MemoryRouter initialEntries={['/sites/s1/publish/site']}>
      <Routes>
        <Route path="/sites/:siteId/publish/site" element={<PublishSiteFlow />} />
        <Route path="/sites/:siteId/pages" element={<div>Pages list</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Continue to review' }));
  await screen.findByRole('heading', { level: 1, name: 'Ready to go live?' });
}

beforeEach(() => {
  h.site = makeSite({ homepage: { title: 'Home', homepage: true, published: true } });
  h.findings = [];
  h.online = CLOUD_OFFLINE;
  h.remoteSiteId = null;
  h.client = createFakeServiceClient();
  h.loadSite.mockClear();
  h.updateContentFileOnly.mockReset();
  h.updateContentFileOnly.mockResolvedValue(undefined);
  h.setAsHomepage.mockReset();
  h.setAsHomepage.mockResolvedValue(undefined);
  h.toastSuccess.mockReset();
  h.fixBilling.mockReset();
  h.signUp = 'open';
  useAccountStore.setState({ ...initialAccountState });
  vi.spyOn(window, 'open').mockImplementation(() => null);
});

describe('PublishSiteFlow redirects', () => {
  test('a local site goes back to Pages', async () => {
    h.online = { kind: 'local', online: false, suspended: false, siteUrl: null, goingOnline: false };
    renderFlow();

    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });

  test('an already Online site goes back to Pages with no toast', async () => {
    h.online = { ...CLOUD_OFFLINE, online: true };
    renderFlow();

    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });

  test('an editor cannot take the site online and sees no address or billing controls', async () => {
    h.online = { ...CLOUD_OFFLINE, role: 'editor' };
    const user = userEvent.setup();
    renderFlow();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Only the site owner can take this site online',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go live' })).not.toBeInTheDocument();
    expect(screen.queryByText('test.sparktype.site')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fix billing' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to pages' }));
    expect(await screen.findByText('Pages list')).toBeInTheDocument();
  });

  test('a suspended site shows one screen with Fix billing and Back to pages', async () => {
    h.online = { ...CLOUD_OFFLINE, suspended: true };
    const user = userEvent.setup();
    renderFlow();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your site is suspended' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Back to pages' }));
    expect(await screen.findByText('Pages list')).toBeInTheDocument();
  });
});

describe('PublishSiteFlow invite mode', () => {
  test('signed out on the cloud path shows coming soon and I have an invite opens sign-in', async () => {
    h.signUp = 'invite';
    useAccountStore.setState({ ...initialAccountState, status: 'signed-out' });
    const user = userEvent.setup();
    renderFlow();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to review' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  test('signed in on the cloud path keeps the publish flow unchanged', async () => {
    h.signUp = 'invite';
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      email: 'alex@example.com',
    });
    renderFlow();

    expect(await screen.findByRole('button', { name: 'Continue to review' })).toBeInTheDocument();
    expect(screen.queryByText(/Sparktype Cloud is coming soon/i)).not.toBeInTheDocument();
  });

  test('a local site is untouched in invite mode', async () => {
    h.signUp = 'invite';
    useAccountStore.setState({ ...initialAccountState, status: 'signed-out' });
    h.online = { kind: 'local', online: false, suspended: false, siteUrl: null, goingOnline: false };
    renderFlow();

    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    expect(screen.queryByText(/Sparktype Cloud is coming soon/i)).not.toBeInTheDocument();
  });
});

describe('PublishSiteFlow step 1', () => {
  test('a draft homepage defaults to publishing it', async () => {
    h.site = makeSite({ homepage: { title: 'Home', homepage: true, published: false } });
    h.findings = [HOMEPAGE_DRAFT_FINDING];
    renderFlow();

    expect(await screen.findByText('Your homepage is a draft')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Publish Home' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Choose another page as the homepage' })).not.toBeChecked();
  });

  test('a missing homepage asks the person to choose a page', async () => {
    h.site = makeSite({
      homepage: { title: 'Home', homepage: true, published: true },
      pages: [{ path: 'content/about.md', title: 'About us' }],
    });
    h.findings = [
      {
        id: 'homepage-missing',
        severity: 'blocking',
        message: 'The site has no homepage.',
        path: null,
        fixHref: '/sites/s1/pages',
      },
    ];
    renderFlow();

    expect(await screen.findByText('Your site has no homepage')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Choose another page as the homepage' })).toBeChecked();
    expect(screen.getByRole('option', { name: 'About us' })).toBeInTheDocument();
  });

  test('descriptions are capped at five with an and n more line', async () => {
    const pages = Array.from({ length: 7 }, (_, index) => ({
      path: `content/page-${index + 1}.md`,
      title: `Page ${index + 1}`,
    }));
    h.site = makeSite({ pages });
    h.findings = pages.map((page) => descriptionFinding(page.path));
    renderFlow();

    expect(await screen.findByText('Pages without a description')).toBeInTheDocument();
    expect(screen.getByLabelText('Page 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Page 5')).toBeInTheDocument();
    expect(screen.queryByLabelText('Page 6')).not.toBeInTheDocument();
    expect(screen.getByText('and 2 more')).toBeInTheDocument();
    expect(
      screen.getByText('You can skip this. Search results show a guess until you add them.'),
    ).toBeInTheDocument();
  });

  test('other warnings show at most three notes and count the rest', async () => {
    const pages = Array.from({ length: 5 }, (_, index) => ({
      path: `content/page-${index + 1}.md`,
      title: `Page ${index + 1}`,
    }));
    h.site = makeSite({ pages });
    h.findings = pages.map((page) => ({
      id: `broken-link:${page.path}:/gone`,
      severity: 'warning' as const,
      message: `${page.title} links to a page that does not exist.`,
      path: page.path,
      fixHref: '/sites/s1/edit/content/page',
    }));
    renderFlow();

    expect(await screen.findByText('Other things to fix')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Fix:/ })).toHaveLength(3);
    expect(screen.getByText('2 more notes')).toBeInTheDocument();
  });

  test('choosing another homepage and taking the site online applies it first', async () => {
    h.site = makeSite({
      homepage: { title: 'Home', homepage: true, published: false },
      pages: [{ path: 'content/about.md', title: 'About us' }],
    });
    h.findings = [HOMEPAGE_DRAFT_FINDING];
    const setOnline = vi.spyOn(h.client, 'setSiteOnline');
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    await screen.findByText('Your homepage is a draft');
    await user.click(screen.getByRole('radio', { name: 'Choose another page as the homepage' }));
    await user.selectOptions(screen.getByLabelText('Homepage'), 'content/about.md');
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText('Pages list');

    expect(h.setAsHomepage).toHaveBeenCalledWith('s1', 'content/about.md');
    expect(setOnline).toHaveBeenCalledWith(h.remoteSiteId, true);
    expect(h.setAsHomepage.mock.invocationCallOrder[0]).toBeLessThan(
      setOnline.mock.invocationCallOrder[0],
    );
  });

  test('publishing the draft homepage clears its schedule and saves it once', async () => {
    h.site = makeSite({
      homepage: {
        title: 'Home',
        homepage: true,
        published: false,
        publishAt: '2026-06-01T09:00:00+01:00',
      },
    });
    h.findings = [HOMEPAGE_DRAFT_FINDING];
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    await screen.findByText('Your homepage is a draft');
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText('Pages list');

    expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1);
    const [, saved] = h.updateContentFileOnly.mock.calls[0] as [string, ParsedMarkdownFile];
    expect(saved.path).toBe('content/home.md');
    expect(saved.frontmatter.published).toBe(true);
    expect(saved.frontmatter.publishAt).toBeUndefined();
  });

  test('a typed description is saved with the final action', async () => {
    h.site = makeSite({ pages: [{ path: 'content/about.md', title: 'About us' }] });
    h.findings = [descriptionFinding('content/about.md')];
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    const input = await screen.findByLabelText('About us');
    await user.type(input, 'What we do');
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText('Pages list');

    expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1);
    const [, saved] = h.updateContentFileOnly.mock.calls[0] as [string, ParsedMarkdownFile];
    expect(saved.path).toBe('content/about.md');
    expect(saved.frontmatter.description).toBe('What we do');
  });

  test('waits for the saves before taking the site online', async () => {
    h.site = makeSite({ pages: [{ path: 'content/about.md', title: 'About us' }] });
    h.findings = [descriptionFinding('content/about.md')];
    h.remoteSiteId = h.client.addSite('Test').id;
    const setOnline = vi.spyOn(h.client, 'setSiteOnline');
    let finishSave: () => void = () => undefined;
    h.updateContentFileOnly.mockImplementation(
      () => new Promise<void>((resolve) => { finishSave = resolve; }),
    );
    const user = userEvent.setup();
    renderFlow();

    const input = await screen.findByLabelText('About us');
    await user.type(input, 'What we do');
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));

    await vi.waitFor(() => expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1));
    expect(setOnline).not.toHaveBeenCalled();

    finishSave();
    await screen.findByText('Pages list');
    expect(setOnline).toHaveBeenCalledWith(h.remoteSiteId, true);
  });
});

describe('PublishSiteFlow review', () => {
  test('shows the address without a protocol and plural-safe counts', async () => {
    h.site = makeSite({
      pages: [{ path: 'content/about.md', title: 'About us' }],
      draft: true,
    });
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.getByText('test.sparktype.site')).toBeInTheDocument();
    expect(screen.getByText('2 pages are published')).toBeInTheDocument();
    expect(screen.getByText('1 draft stays private')).toBeInTheDocument();
  });

  test('omits the draft clause at zero drafts', async () => {
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.getByText('1 page is published')).toBeInTheDocument();
    expect(screen.queryByText(/stays? private/)).not.toBeInTheDocument();
  });

  test('Cancel goes back to Pages', async () => {
    const user = userEvent.setup();
    renderFlow();

    await screen.findByText('Check your site');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Pages list')).toBeInTheDocument();
  });
});

describe('PublishSiteFlow thumbnail', () => {
  beforeEach(() => requestThumbnailSpy.mockClear());

  test('going online asks for a fresh thumbnail', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText('Pages list');
    expect(requestThumbnailSpy).toHaveBeenCalledWith('s1', { force: true });
  });

  test('a failed attempt to go online does not', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('not_ready');
    };
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText(SITE_NOT_READY);
    expect(requestThumbnailSpy).not.toHaveBeenCalled();
  });
});

describe('PublishSiteFlow success and failures', () => {
  test('success toasts Your site is online with View site and opens the address', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));
    await screen.findByText('Pages list');

    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      'Your site is live',
      expect.objectContaining({ action: expect.objectContaining({ label: 'View site' }) }),
    );
    const options = h.toastSuccess.mock.lastCall?.[1] as { action: { onClick(): void } };
    options.action.onClick();
    expect(window.open).toHaveBeenCalledWith(
      'https://test.sparktype.site',
      '_blank',
      'noopener,noreferrer',
    );
  });

  test('not_ready stays on the review with the wait message', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('not_ready');
    };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));

    expect(await screen.findByText(SITE_NOT_READY)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Ready to go live?' }),
    ).toBeInTheDocument();
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });

  test('suspended shows Fix billing on the review', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('suspended');
    };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));

    expect(await screen.findByText(SITE_SUSPENDED)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);
  });

  test('offline and server failures ask for another try', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('offline');
    };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));

    expect(await screen.findByText(SITE_ONLINE_FAILED)).toBeInTheDocument();
  });

  test('email_not_verified asks the person to verify instead of failing the review', async () => {
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('email_not_verified', 403);
    };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Go live' }));

    expect(
      await screen.findByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    // Nothing went online, and the review says so plainly.
    expect(await screen.findByText(SITE_ONLINE_VERIFY_REQUIRED)).toBeInTheDocument();
    expect(screen.queryByText(SITE_ONLINE_FAILED)).not.toBeInTheDocument();
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });
});
