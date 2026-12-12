import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { createTestAppStore } from '@/test/support/testAppStore';
import * as localSiteFs from '@/core/services/localFileSystem.service';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('@/core/services/siteSecrets.service', () => ({
  loadSiteSecretsFromDb: vi.fn(async () => ({})),
  deleteSiteSecretsFromDb: vi.fn(async () => undefined),
}));

const ID = 'redirect-recording';

beforeEach(async () => {
  await resetIndexedDbForTests();
  localStorage.clear();
});

async function setup() {
  const store = createTestAppStore();
  await store.getState().addSite(createSiteFixture('nestedPagesSite', { siteId: ID }));
  const file = (path: string) => store.getState().getSiteById(ID)!.contentFiles!.find((f) => f.path === path);
  const redirects = (path: string) => file(path)?.frontmatter.redirect_from;
  return { store, file, redirects };
}

describe('repositionNode with keepOldAddress', () => {
  test('the moved page and the pages under it each record their old address', async () => {
    const { store, redirects } = await setup();
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0, { keepOldAddress: true });
    expect(redirects('content/home/about.md')).toEqual(['/about']);
    expect(redirects('content/home/about/team.md')).toEqual(['/about/team']);
  });

  test('without the option nothing is recorded', async () => {
    const { store, redirects } = await setup();
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0);
    await store.getState().repositionNode(ID, 'content/home/about.md', 'content/home.md', 0, { keepOldAddress: false });
    expect(redirects('content/home/about.md')).toBeUndefined();
  });

  test('is saved to storage, not only to memory', async () => {
    const { store } = await setup();
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0, { keepOldAddress: true });
    const persisted = await localSiteFs.getSiteContentFiles(ID);
    expect(persisted.find((f) => f.path === 'content/home/about.md')?.frontmatter.redirect_from).toEqual(['/about']);
  });

  test('moving back drops the entry that is the address again and keeps the way out', async () => {
    const { store, redirects } = await setup();
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0, { keepOldAddress: true });
    await store.getState().repositionNode(ID, 'content/home/about.md', null, 1, { keepOldAddress: true });
    expect(redirects('content/about.md')).toEqual(['/home/about']);
    expect(redirects('content/about/team.md')).toEqual(['/home/about/team']);
  });

  test('a collection page keeps its address, so records nothing', async () => {
    const { store, file, redirects } = await setup();
    const about = file('content/about.md')!;
    await store.getState().updateContentFileOnly(ID, { ...about, frontmatter: { ...about.frontmatter, collection: 'news' } });
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0, { keepOldAddress: true });
    expect(redirects('content/home/about.md')).toBeUndefined();
  });
});

describe('setAsHomepage', () => {
  test('the new homepage records its old address, which then redirects to the root', async () => {
    const { store, redirects } = await setup();
    await store.getState().setAsHomepage(ID, 'content/about.md');
    expect(redirects('content/about.md')).toEqual(['/about']);
    expect(redirects('content/home.md')).toBeUndefined();
  });
});

describe('setAsHomepage swapped back and forth', () => {
  test('a page that is demoted does not keep a redirect to its own address', async () => {
    const { store, redirects } = await setup();
    await store.getState().setAsHomepage(ID, 'content/about.md');
    await store.getState().setAsHomepage(ID, 'content/home.md');
    expect(redirects('content/about.md')).toBeUndefined();
    expect(redirects('content/home.md')).toEqual(['/home']);
  });
});

describe('a failure while recording redirects', () => {
  test('says the page moved but its old address was not kept, and does not claim to revert', async () => {
    const { store } = await setup();
    const { toast } = await import('sonner');
    vi.mocked(toast.error).mockClear();
    const real = store.getState().updateContentFileOnly;
    store.setState({ updateContentFileOnly: async () => { throw new Error('storage full'); } } as never);
    await store.getState().repositionNode(ID, 'content/about/team.md', null, 0, { keepOldAddress: true });
    store.setState({ updateContentFileOnly: real } as never);
    const messages = vi.mocked(toast.error).mock.calls.map((c) => String(c[0]));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/moved/i);
    expect(messages[0]).toMatch(/old address/i);
    expect(messages[0]).not.toMatch(/revert/i);
  });
});

describe('renamePageKeepingAddress', () => {
  test('renames the page and its pages and records every old address', async () => {
    const { store, redirects } = await setup();
    const result = await store.getState().renamePageKeepingAddress(ID, 'content/about.md', 'company', true);
    expect(result).toMatchObject({ success: true, newFilePath: 'content/company.md' });
    expect(redirects('content/company.md')).toEqual(['/about']);
    expect(redirects('content/company/team.md')).toEqual(['/about/team']);
  });

  test('records nothing when the option is off', async () => {
    const { store, redirects } = await setup();
    await store.getState().renamePageKeepingAddress(ID, 'content/about.md', 'company', false);
    expect(redirects('content/company.md')).toBeUndefined();
  });

  test('refuses a clash and changes nothing', async () => {
    const { store, file } = await setup();
    const result = await store.getState().renamePageKeepingAddress(ID, 'content/about.md', 'home', true);
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(file('content/about.md')?.frontmatter.redirect_from).toBeUndefined();
    expect(file('content/home.md')).toBeDefined();
  });

  test('moving and then renaming accumulates both old addresses', async () => {
    const { store, redirects } = await setup();
    await store.getState().repositionNode(ID, 'content/about.md', 'content/home.md', 0, { keepOldAddress: true });
    await store.getState().renamePageKeepingAddress(ID, 'content/home/about.md', 'home/company', true);
    expect(redirects('content/home/company.md')).toEqual(['/about', '/home/about']);
  });
});
