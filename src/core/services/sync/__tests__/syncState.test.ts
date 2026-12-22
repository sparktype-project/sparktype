import { listMetadataKeys, readMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';
import { resetIndexedDbForTests } from '@/test/support/storage';
import {
  pendingRemoteDeletes,
  servicesSyncState,
  syncRole,
  syncToken,
  type ServicesSyncState,
} from '../syncState';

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

  test('a record stores its role, and a missing role means owner', async () => {
    await servicesSyncState.save(createState({ siteId: 'editor-site', role: 'editor' }));
    await servicesSyncState.save(createState({ siteId: 'owner-site', role: 'owner' }));
    const legacy: Record<string, unknown> = { ...createState(), siteId: 'no-role-site' };
    delete legacy.role;
    await writeMetadata('servicesSyncState', 'no-role-site', legacy);

    const editor = await servicesSyncState.get('editor-site');
    const owner = await servicesSyncState.get('owner-site');
    const missing = await servicesSyncState.get('no-role-site');

    expect(editor?.role).toBe('editor');
    expect(owner?.role).toBe('owner');
    expect(missing?.role).toBeUndefined();
    expect(syncRole(editor!)).toBe('editor');
    expect(syncRole(owner!)).toBe('owner');
    expect(syncRole(missing!)).toBe('owner');
  });
});

describe('pendingRemoteDeletes', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
  });

  test('starts empty', async () => {
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
  });

  test('add persists the id in the metadata store and does not look like a connected site', async () => {
    await pendingRemoteDeletes.add('remote-orphan');

    await expect(pendingRemoteDeletes.list()).resolves.toEqual(['remote-orphan']);
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
  });

  test('add keeps the order and does not duplicate an id', async () => {
    await pendingRemoteDeletes.add('remote-a');
    await pendingRemoteDeletes.add('remote-b');
    await pendingRemoteDeletes.add('remote-a');

    await expect(pendingRemoteDeletes.list()).resolves.toEqual(['remote-a', 'remote-b']);
  });

  test('remove drops one id and removing the last one clears the entry', async () => {
    await pendingRemoteDeletes.save(['remote-a', 'remote-b']);

    await pendingRemoteDeletes.remove('remote-a');
    await expect(pendingRemoteDeletes.list()).resolves.toEqual(['remote-b']);

    await pendingRemoteDeletes.remove('remote-b');
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
    await expect(readMetadata('servicesSyncPendingDeletes', 'pendingRemoteDeletes')).resolves.toBeNull();
  });

  test('a corrupt entry reads as empty', async () => {
    await writeMetadata('servicesSyncPendingDeletes', 'pendingRemoteDeletes', 'not a list');

    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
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
