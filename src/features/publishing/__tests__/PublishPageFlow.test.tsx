import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { saveSite } from '@/core/services/localFileSystem.service';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import { createFakeServiceClient, type FakeServiceClient } from '@/core/services/sync/__tests__/fakeServiceClient';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { createSyncEngine } from '@/core/services/sync/syncEngine';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { servicesSyncState } from '@/core/services/sync/syncState';
import { formatScheduledAt } from '@/core/services/scheduleFormat';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';
import type { SiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { VerifyEmailDialogHost } from '@/features/sync/VerifyEmailDialogHost';
import { useVerifyEmailDialogStore } from '@/features/sync/verifyEmailDialogStore';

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
  toastError: vi.fn(),
  syncEngine: null as unknown as { syncNow: (siteId: string) => Promise<void> },
  fixBilling: vi.fn(async () => undefined),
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
  useRemoteSite: () => ({ loading: false, remoteSiteId: h.remoteSiteId, remote: null }),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => h.client,
  getSyncEngine: () => h.syncEngine,
}));

vi.mock('@/features/sites/BillingBanner', () => ({
  useFixBilling: () => h.fixBilling,
}));

vi.mock('sonner', () => ({
  toast: { success: h.toastSuccess, error: h.toastError, warning: vi.fn(), info: vi.fn() },
}));

vi.mock('@/core/services/thumbnails/thumbnailQueue', () => ({ requestThumbnail: (...a: unknown[]) => requestThumbnailSpy(...a), cancelThumbnail: vi.fn() }));
const requestThumbnailSpy = vi.fn();

import PublishPageFlow from '../PublishPageFlow';

const LOCAL: SiteOnlineState = {
  kind: 'local',
  online: false,
  suspended: false,
  siteUrl: null,
  goingOnline: false,
};

const CLOUD_OFFLINE: SiteOnlineState = {
  kind: 'cloud',
  online: false,
  suspended: false,
  siteUrl: 'https://test.sparktype.site',
  goingOnline: false,
};

const CLOUD_ONLINE: SiteOnlineState = { ...CLOUD_OFFLINE, online: true };

function file(
  path: string,
  frontmatter: Record<string, unknown> = {},
  content = 'Body',
): ParsedMarkdownFile {
  const slug = path.replace(/^content\//, '').replace(/\.md$/, '');
  return {
    slug,
    path,
    content,
    frontmatter: { title: slug, layout: 'page', ...frontmatter },
  } as ParsedMarkdownFile;
}

function makeSite(frontmatter: Record<string, unknown> = {}): LocalSiteData {
  return {
    siteId: 's1',
    manifest: {
      siteId: 's1',
      title: 'Test site',
      description: '',
      generatorVersion: '1',
      theme: {} as never,
      structure: [
        { type: 'page', title: 'Home', path: 'content/home.md', slug: 'home', navOrder: 0 },
        { type: 'page', title: 'About us', path: 'content/about-us.md', slug: 'about-us', navOrder: 1 },
      ],
      tagGroups: [{ id: 'category', name: 'Category', applicableCollections: [] }],
      tags: [{ id: 'tag-1', name: 'News', groupId: 'category' }],
    } as never,
    contentFiles: [
      file('content/home.md', { title: 'Home', homepage: true }),
      file('content/about-us.md', {
        title: 'About us',
        description: 'We build things.',
        tags: { category: ['tag-1'] },
        featured_image: { serviceId: 'local', src: 'assets/originals/hero.jpg', alt: 'A team' },
        ...frontmatter,
      }),
    ],
    layoutFiles: [],
    themeFiles: [],
    secrets: {},
  } as unknown as LocalSiteData;
}

function collectionSite(): LocalSiteData {
  const site = makeSite();
  site.manifest.collections = [
    { id: 'posts', name: 'Posts', contentPath: 'content/posts/', defaultItemLayout: 'item' },
  ];
  site.manifest.collectionItems = [
    { collectionId: 'posts', slug: 'hello', path: 'content/posts/hello.md', title: 'Hello', url: '' },
  ];
  site.contentFiles?.push(file('content/posts/hello.md', { title: 'Hello post' }));
  return site;
}

function renderFlow(entry = '/sites/s1/publish/page/about-us') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/sites/:siteId/publish/page/*" element={<PublishPageFlow />} />
        <Route path="/sites/:siteId/publish/site" element={<div>Site flow</div>} />
        <Route path="/sites/:siteId/pages" element={<div>Pages list</div>} />
        <Route path="/sites/:siteId/collections/:collectionId" element={<div>Collection list</div>} />
        <Route path="/sites/:siteId/edit/content/*" element={<div>Editor</div>} />
      </Routes>
      <VerifyEmailDialogHost />
    </MemoryRouter>,
  );
}

async function openReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Continue to review' }));
  await screen.findByRole('heading', { level: 1, name: /^Ready to publish/ });
}

beforeEach(() => {
  useVerifyEmailDialogStore.setState({ open: false, email: undefined });
  h.site = makeSite();
  h.findings = [];
  h.online = LOCAL;
  h.remoteSiteId = null;
  h.client = createFakeServiceClient();
  h.loadSite.mockClear();
  h.updateContentFileOnly.mockReset();
  h.updateContentFileOnly.mockResolvedValue(undefined);
  h.setAsHomepage.mockReset();
  h.setAsHomepage.mockResolvedValue(undefined);
  h.toastSuccess.mockReset();
  h.toastError.mockReset();
  h.syncEngine = { syncNow: vi.fn(async () => undefined) };
  useServicesSyncStore.setState({ statuses: {} });
  h.fixBilling.mockReset();
  vi.spyOn(window, 'open').mockImplementation(() => null);
});

describe('PublishPageFlow step 1', () => {
  test('always renders the fields pre-filled from the page', async () => {
    renderFlow();

    expect(await screen.findByLabelText('Title')).toHaveValue('About us');
    expect(screen.getByLabelText('Description')).toHaveValue('We build things.');
    expect(screen.getByTestId('publish-page-address')).toHaveTextContent('/about-us');
    expect(screen.getByText('News')).toBeInTheDocument();
    expect(screen.getByLabelText('Image alt text')).toHaveValue('A team');
  });

  test('a missing title blocks with the error on the field', async () => {
    h.site = makeSite({ title: '' });
    const user = userEvent.setup();
    renderFlow();

    const title = await screen.findByLabelText('Title');
    expect(title).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Continue to review' }));

    expect(screen.getByText('Add a title to publish')).toBeInTheDocument();
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'Check your page details' })).toBeInTheDocument();
  });

  test('an empty description is highlighted amber with the hint', async () => {
    h.site = makeSite({ description: '' });
    renderFlow();

    const description = await screen.findByLabelText('Description');
    expect(description).toHaveClass('border-amber-400');
    expect(screen.getByText('Search results show a guess until you add one.')).toBeInTheDocument();
  });

  test('blocking findings that need the editor stop the flow with a Fix before you publish message', async () => {
    h.findings = [
      {
        id: 'missing-image:content/about-us.md:assets/missing.jpg',
        severity: 'blocking',
        message: 'About us uses a missing image.',
        path: 'content/about-us.md',
        fixHref: '/sites/s1/edit/content/about-us',
      },
    ];
    const user = userEvent.setup();
    renderFlow();

    expect(await screen.findByText('About us uses a missing image.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue to review' }));

    expect(screen.getByText('Fix this before you publish')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Check your page details' })).toBeInTheDocument();
  });

  test('a missing file shows a not-found state with Back to pages', async () => {
    const user = userEvent.setup();
    renderFlow('/sites/s1/publish/page/nope');

    expect(await screen.findByRole('heading', { level: 1, name: "We couldn't find that page" })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to pages' }));
    expect(await screen.findByText('Pages list')).toBeInTheDocument();
  });
});

describe('PublishPageFlow review rows', () => {
  test('continue moves to the review with the page summary', async () => {
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.getByRole('heading', { level: 1, name: 'Ready to publish About us?' })).toHaveFocus();
    expect(screen.getByText('About us')).toBeInTheDocument();
    expect(screen.getByText('/about-us')).toBeInTheDocument();
    expect(screen.getByText('Right now')).toBeInTheDocument();
  });

  test('a local site has no site row', async () => {
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.queryByText('Make site live too')).not.toBeInTheDocument();
    expect(screen.queryByText('Your site is suspended')).not.toBeInTheDocument();
  });

  test('a cloud unpublished site offers the switch, on by default', async () => {
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.getByText('Make site live too')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Make site live too' })).toBeChecked();
    expect(
      screen.getByText("Your site is unpublished. Visitors can't see this page until it's live."),
    ).toBeInTheDocument();
  });

  test('an editor has no online switch or billing row on a shared site', async () => {
    h.online = { ...CLOUD_OFFLINE, role: 'editor' };
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.queryByText('Make site live too')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Make site live too' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fix billing' })).not.toBeInTheDocument();
  });

  test('an editor of a suspended site sees no suspension or billing row', async () => {
    h.online = { ...CLOUD_OFFLINE, role: 'editor', suspended: true };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.queryByText('Your site is suspended')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fix billing' })).not.toBeInTheDocument();
  });

  test('a cloud online site has no site row', async () => {
    h.online = CLOUD_ONLINE;
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.queryByText('Make site live too')).not.toBeInTheDocument();
  });

  test('a suspended site shows the suspension and Fix billing instead of the switch', async () => {
    h.online = { ...CLOUD_OFFLINE, suspended: true };
    const user = userEvent.setup();
    renderFlow();

    await openReview(user);

    expect(screen.getByText('Your site is suspended')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Make site live too' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);
  });
});

describe('PublishPageFlow schedule chooser', () => {
  test('writing a schedule stores publishAt in the page settings format', async () => {
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);

    await user.click(screen.getByRole('button', { name: 'Right now' }));
    await user.click(screen.getByRole('radio', { name: 'Schedule for later' }));
    const input = screen.getByLabelText('Publish at');
    fireEvent.change(input, { target: { value: '2026-06-10T09:30' } });

    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    await vi.waitFor(() => expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1));
    const saved = h.updateContentFileOnly.mock.calls[0][1] as ParsedMarkdownFile;
    expect(saved.frontmatter.publishAt).toMatch(/^2026-06-10T09:30:00[+-]\d{2}:\d{2}$/);
    expect(saved.frontmatter.published).toBe(true);
  });

  test('Right now clears an existing schedule', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    h.site = makeSite({ publishAt: future });
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);

    expect(screen.getByRole('button', { name: new RegExp(`Scheduled for` ) })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: new RegExp(`Scheduled for` ) }));
    await user.click(screen.getByRole('radio', { name: 'Right now' }));
    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    await vi.waitFor(() => expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1));
    const saved = h.updateContentFileOnly.mock.calls[0][1] as ParsedMarkdownFile;
    expect(saved.frontmatter.publishAt).toBeUndefined();
  });

  test('an invalid stored schedule is shown as an error on the When row', async () => {
    h.site = makeSite({ publishAt: 'whenever' });
    h.findings = [
      {
        id: 'invalid-publish-at:content/about-us.md',
        severity: 'warning',
        message: 'About us has an invalid schedule.',
        path: 'content/about-us.md',
        fixHref: '/sites/s1/edit/content/about-us',
      },
    ];
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);

    expect(screen.getByText(/not a valid date and time/)).toBeInTheDocument();
  });
});

describe('PublishPageFlow thumbnail', () => {
  beforeEach(() => requestThumbnailSpy.mockClear());

  test('taking an offline site online asks for a fresh thumbnail', async () => {
    const remote = h.client.addSite('Test');
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = remote.id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');
    expect(requestThumbnailSpy).toHaveBeenCalledWith('s1', { force: true });
  });

  test('publishing a page to an already Online site asks for a fresh thumbnail too', async () => {
    h.online = CLOUD_ONLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');
    expect(requestThumbnailSpy).toHaveBeenCalledWith('s1', { force: true });
  });

  test('a page that fails to save does not ask for a thumbnail', async () => {
    h.online = CLOUD_ONLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    h.updateContentFileOnly.mockRejectedValueOnce(new Error('disk'));
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText(/couldn.t publish/i).catch(() => undefined);
    expect(requestThumbnailSpy).not.toHaveBeenCalled();
  });
});

describe('PublishPageFlow publish', () => {
  test('writes the frontmatter once with published true and takes an offline site online', async () => {
    const remote = h.client.addSite('Test');
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = remote.id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);

    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    await screen.findByText('Pages list');
    expect(h.updateContentFileOnly).toHaveBeenCalledTimes(1);
    const [siteId, saved] = h.updateContentFileOnly.mock.calls[0] as [string, ParsedMarkdownFile];
    expect(siteId).toBe('s1');
    expect(saved.frontmatter).toMatchObject({
      title: 'About us',
      description: 'We build things.',
      published: true,
      tags: { category: ['tag-1'] },
    });
    expect((saved.frontmatter.featured_image as { alt: string }).alt).toBe('A team');
    expect(h.client.calls.setSiteOnline).toBe(1);
    expect((await h.client.getSite(remote.id)).online).toBe(true);
  });

  test('does not take an already Online site online again', async () => {
    h.online = CLOUD_ONLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.client.calls.setSiteOnline).toBe(0);
  });

  test('does not call the service for a local site', async () => {
    h.online = LOCAL;
    h.remoteSiteId = null;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.client.calls.setSiteOnline).toBe(0);
  });

  test('the switch off leaves the site offline and says so', async () => {
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('switch', { name: 'Make site live too' }));
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.client.calls.setSiteOnline).toBe(0);
    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      'About us is published',
      expect.objectContaining({
        description: "Your site is unpublished, so visitors can't see it yet.",
      }),
    );
  });

  test('a collection item returns to its collection list', async () => {
    h.site = collectionSite();
    const user = userEvent.setup();
    renderFlow('/sites/s1/publish/page/posts/hello');

    expect(await screen.findByLabelText('Title')).toHaveValue('Hello post');
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    expect(await screen.findByText('Collection list')).toBeInTheDocument();
  });

  test('a failed save stays on the review with the error and keeps the edits', async () => {
    h.updateContentFileOnly.mockRejectedValueOnce(new Error('storage full'));
    const user = userEvent.setup();
    renderFlow();
    const title = await screen.findByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'A better title');
    await openReview(user);

    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    expect(
      await screen.findByText("We couldn't publish this page. Check your connection and try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Ready to publish A better title?' })).toBeInTheDocument();
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });
});

describe('PublishPageFlow toasts', () => {
  test('an online site offers View page, opening the public address', async () => {
    h.online = CLOUD_ONLINE;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      'About us is published',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'View page' }),
      }),
    );
    const options = h.toastSuccess.mock.lastCall?.[1] as { action: { onClick(): void } };
    options.action.onClick();
    expect(window.open).toHaveBeenCalledWith(
      'https://test.sparktype.site/about-us',
      '_blank',
      'noopener,noreferrer',
    );
  });

  test('a local site has just the message', async () => {
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.toastSuccess).toHaveBeenLastCalledWith('About us is published', {});
  });

  test('a scheduled page says when it is scheduled', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    h.site = makeSite({ publishAt: future });
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      `About us is scheduled for ${formatScheduledAt(future)}`,
      {},
    );
  });

  test('the offline toast Go live action opens the site flow', async () => {
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('switch', { name: 'Make site live too' }));
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    const options = h.toastSuccess.mock.lastCall?.[1] as { action: { label: string; onClick(): void } };
    expect(options.action.label).toBe('Go live');
    options.action.onClick();
    expect(await screen.findByText('Site flow')).toBeInTheDocument();
  });

  test('a failed setSiteOnline says the site could not be taken online', async () => {
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('offline');
    };
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));
    await screen.findByText('Pages list');

    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      "About us is published. We couldn't make your site live.",
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Go live' }),
      }),
    );
  });

  test('email_not_verified finishes the publish, says the site stayed offline and opens verify', async () => {
    h.online = CLOUD_OFFLINE;
    h.remoteSiteId = h.client.addSite('Test').id;
    h.client.failures.setSiteOnline = () => {
      throw new ServiceError('email_not_verified', 403);
    };
    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    // The page was already saved as published: finish the normal completion.
    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    expect(h.toastSuccess).toHaveBeenLastCalledWith(
      "About us is published. We couldn't make your site live.",
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Go live' }),
      }),
    );

    // And ask the person to verify as well.
    expect(
      await screen.findByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });
});

describe('PublishPageFlow sync failure', () => {
  test('an editor owner_unavailable push failure shows its message and does not claim it reached the site', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Shared', { role: 'editor' });
    await clearMetadataStore('servicesSyncState');
    await saveSite(createSiteFixture('basicSite', { siteId: 's1' }));
    await servicesSyncState.save({
      siteId: 's1',
      remoteSiteId: remote.id,
      ownerId: 'fake-owner',
      role: 'editor',
      lastSyncedRevision: null,
      baseIndex: {},
      lastBuiltHash: null,
      pending: true,
      status: 'synced',
      lastError: null,
      lastSyncedAt: null,
    });
    fake.failures.prepare = () => {
      throw new ServiceError('owner_unavailable', 403);
    };
    h.client = fake;
    h.online = { ...CLOUD_ONLINE, role: 'editor' };
    h.remoteSiteId = remote.id;
    h.syncEngine = createSyncEngine({ client: fake });

    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    const detail = "Changes can't be published right now. Contact the site owner";
    expect(h.toastError).toHaveBeenCalledWith(
      "About us is saved, but it hasn't reached the site.",
      expect.objectContaining({ description: detail }),
    );
    expect(h.toastSuccess).not.toHaveBeenCalled();
    expect(useServicesSyncStore.getState().statuses.s1).toMatchObject({
      status: 'error',
      detail,
    });
  });

  test('an editor upload_limit push failure shows its message and does not claim it reached the site', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Shared', { role: 'editor' });
    await clearMetadataStore('servicesSyncState');
    await saveSite(createSiteFixture('basicSite', { siteId: 's1' }));
    await servicesSyncState.save({
      siteId: 's1',
      remoteSiteId: remote.id,
      ownerId: 'fake-owner',
      role: 'editor',
      lastSyncedRevision: null,
      baseIndex: {},
      lastBuiltHash: null,
      pending: true,
      status: 'synced',
      lastError: null,
      lastSyncedAt: null,
    });
    fake.failures.prepare = () => {
      throw new ServiceError('upload_limit', 413);
    };
    h.client = fake;
    h.online = { ...CLOUD_ONLINE, role: 'editor' };
    h.remoteSiteId = remote.id;
    h.syncEngine = createSyncEngine({ client: fake });

    const user = userEvent.setup();
    renderFlow();
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Publish page' }));

    expect(await screen.findByText('Pages list')).toBeInTheDocument();
    const detail =
      'These changes are too large to upload at once. Editors can upload up to 500 MB of new files at a time.';
    expect(h.toastError).toHaveBeenCalledWith(
      "About us is saved, but it hasn't reached the site.",
      expect.objectContaining({ description: detail }),
    );
    expect(h.toastSuccess).not.toHaveBeenCalled();
    expect(useServicesSyncStore.getState().statuses.s1).toMatchObject({
      status: 'error',
      detail,
    });
  });
});
