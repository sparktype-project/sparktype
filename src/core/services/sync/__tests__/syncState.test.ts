import { listMetadataKeys, readMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { servicesSyncState, syncToken, type ServicesSyncState } from '../syncState';

function createState(overrides: Partial<ServicesSyncState> = {}): ServicesSyncState {
  return {
    siteId: 'site-a',
    remoteSiteId: 'remote-1',
    lastSyncedRevision: 3,
    baseIndex: {
      'content/index.md': { hash: 'aa11', size: 12 },
      'manifest.json': { hash: 'bb22', size: 34 },
    },
    lastBuiltHash: 'cc33',
    lastPublicHash: null,
    lastBuiltIndex: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('servicesSyncState', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
  });

  test('save then get returns the same state', async () => {
    const state = createState();

    await servicesSyncState.save(state);

    await expect(servicesSyncState.get('site-a')).resolves.toEqual(state);
  });

  test('get of an unknown site returns null', async () => {
    await expect(servicesSyncState.get('never-saved')).resolves.toBeNull();
  });

  test('clear removes the saved state', async () => {
    await servicesSyncState.save(createState());

    await servicesSyncState.clear('site-a');

    await expect(servicesSyncState.get('site-a')).resolves.toBeNull();
  });

  test('separate sites keep their own state', async () => {
    await servicesSyncState.save(createState());
    await servicesSyncState.save(createState({ siteId: 'site-b', remoteSiteId: 'remote-2', lastSyncedRevision: 9 }));

    await expect(servicesSyncState.get('site-a')).resolves.toMatchObject({ remoteSiteId: 'remote-1', lastSyncedRevision: 3 });
    await expect(servicesSyncState.get('site-b')).resolves.toMatchObject({ remoteSiteId: 'remote-2', lastSyncedRevision: 9 });
  });

  test('a record stored before the built-tree fields reads them as null', async () => {
    const legacy: Record<string, unknown> = { ...createState(), siteId: 'legacy-site' };
    delete legacy.lastPublicHash;
    delete legacy.lastBuiltIndex;
    await writeMetadata('servicesSyncState', 'legacy-site', legacy);

    await expect(servicesSyncState.get('legacy-site')).resolves.toMatchObject({
      lastPublicHash: null,
      lastBuiltIndex: null,
    });
  });
});

describe('syncToken', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
  });

  test('get returns null before a token is set', async () => {
    await expect(syncToken.get()).resolves.toBeNull();
  });

  test('set then get returns the token, kept in its own metadata store', async () => {
    await syncToken.set('dev-token');

    await expect(syncToken.get()).resolves.toBe('dev-token');
    await expect(readMetadata<string>('servicesSyncAuth', 'token')).resolves.toBe('dev-token');
    await expect(listMetadataKeys('servicesSyncState')).resolves.toEqual([]);
  });

  test('clear removes the token', async () => {
    await syncToken.set('dev-token');

    await syncToken.clear();

    await expect(syncToken.get()).resolves.toBeNull();
  });
});
