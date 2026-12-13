import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { createTestAppStore } from '@/test/support/testAppStore';

const cancelThumbnail = vi.fn();
const deleteThumbnail = vi.fn();

vi.mock('@/core/services/thumbnails/thumbnailQueue', () => ({
  cancelThumbnail: (...a: unknown[]) => cancelThumbnail(...a),
  requestThumbnail: vi.fn(),
}));
vi.mock('@/core/services/thumbnails/siteThumbnail.store', () => ({
  deleteThumbnail: (...a: unknown[]) => deleteThumbnail(...a),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

describe('siteSlice.deleteSiteAndState thumbnails', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    cancelThumbnail.mockClear();
    deleteThumbnail.mockReset();
    deleteThumbnail.mockResolvedValue(undefined);
  });

  test('drops a waiting capture and removes the stored thumbnail', async () => {
    const store = createTestAppStore();
    await store.getState().addSite(createSiteFixture('basicSite', { siteId: 'gone' }));
    await store.getState().deleteSiteAndState('gone');
    expect(cancelThumbnail).toHaveBeenCalledWith('gone');
    expect(deleteThumbnail).toHaveBeenCalledWith('gone');
  });

  test('still deletes the site when removing the thumbnail fails', async () => {
    deleteThumbnail.mockRejectedValue(new Error('storage busy'));
    const store = createTestAppStore();
    await store.getState().addSite(createSiteFixture('basicSite', { siteId: 'gone' }));
    await store.getState().deleteSiteAndState('gone');
    expect(store.getState().sites.find((s) => s.siteId === 'gone')).toBeUndefined();
  });
});
