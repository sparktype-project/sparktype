import { beforeEach, describe, expect, test, vi } from 'vitest';
import { toastDeleteFailed, toastLocalCopyReady, toastSiteDeleted } from '../siteToasts';

const { toastMock } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('sonner', () => ({ toast: toastMock }));

describe('siteToasts', () => {
  beforeEach(() => {
    toastMock.success.mockReset();
    toastMock.error.mockReset();
  });

  test('announces a local copy with an Open action', () => {
    const onOpen = vi.fn();

    toastLocalCopyReady({ name: 'Harbour Cafe', onOpen });

    expect(toastMock.success).toHaveBeenCalledWith(
      'A local copy of Harbour Cafe is on this device.',
      { action: { label: 'Open', onClick: onOpen } },
    );
  });

  test('keeps the existing delete messages', () => {
    toastSiteDeleted('Harbour Cafe');
    toastDeleteFailed('Harbour Cafe');

    expect(toastMock.success).toHaveBeenCalledWith('Site "Harbour Cafe" has been deleted.');
    expect(toastMock.error).toHaveBeenCalledWith('Failed to delete site "Harbour Cafe".');
  });
});
