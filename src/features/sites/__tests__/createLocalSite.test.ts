import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createLocalSite } from '../createLocalSite';

const { addSiteMock, getMergedThemeDataForFormMock } = vi.hoisted(() => ({
  addSiteMock: vi.fn(),
  getMergedThemeDataForFormMock: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: {
    getState: () => ({ addSite: addSiteMock }),
  },
}));

vi.mock('@/core/services/config/theme.service', () => ({
  getMergedThemeDataForForm: getMergedThemeDataForFormMock,
}));

describe('createLocalSite', () => {
  beforeEach(() => {
    addSiteMock.mockReset();
    getMergedThemeDataForFormMock.mockReset();
    addSiteMock.mockResolvedValue(undefined);
    getMergedThemeDataForFormMock.mockResolvedValue({
      schema: null,
      initialConfig: { accent: 'blue' },
    });
  });

  test('creates a site with the default theme, empty description and no edit protection', async () => {
    const { siteId } = await createLocalSite({ title: '  Harbour café ' });

    expect(siteId).toMatch(/^harbour-cafe-[0-9a-f]{8}$/);
    expect(getMergedThemeDataForFormMock).toHaveBeenCalledWith('sparksite', {});

    const saved = addSiteMock.mock.calls[0][0];
    expect(saved.siteId).toBe(siteId);
    expect(saved.manifest).toMatchObject({
      siteId,
      title: 'Harbour café',
      description: '',
      theme: { name: 'sparksite', config: { accent: 'blue' } },
      structure: [],
    });
    expect(saved.manifest.auth).toBeUndefined();
    expect(saved.contentFiles).toEqual([]);
    expect(saved.themeFiles).toEqual([]);
    expect(saved.layoutFiles).toEqual([]);
  });
});
