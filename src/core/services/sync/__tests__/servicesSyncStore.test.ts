import { useServicesSyncStore } from '../servicesSyncStore';

function resetStore() {
  useServicesSyncStore.setState({ statuses: {} });
}

describe('useServicesSyncStore', () => {
  beforeEach(resetStore);

  test('a site with no status starts from the default', () => {
    expect(useServicesSyncStore.getState().statuses['site-a']).toBeUndefined();
  });

  test('setStatus creates an entry for a site', () => {
    useServicesSyncStore.getState().setStatus('site-a', { status: 'syncing' });

    expect(useServicesSyncStore.getState().statuses['site-a']).toEqual({ status: 'syncing' });
  });

  test('setStatus merges into the existing entry', () => {
    const { setStatus } = useServicesSyncStore.getState();

    setStatus('site-a', { status: 'conflict', conflicts: ['content/a.md'] });
    setStatus('site-a', { status: 'syncing' });

    expect(useServicesSyncStore.getState().statuses['site-a']).toEqual({
      status: 'syncing',
      conflicts: ['content/a.md'],
    });
  });

  test('statuses stay separate per site', () => {
    const { setStatus } = useServicesSyncStore.getState();

    setStatus('site-a', { status: 'offline' });
    setStatus('site-b', { status: 'synced' });

    expect(useServicesSyncStore.getState().statuses).toEqual({
      'site-a': { status: 'offline' },
      'site-b': { status: 'synced' },
    });
  });

  test('a patch can set detail and updateAvailable', () => {
    useServicesSyncStore.getState().setStatus('site-a', {
      status: 'synced',
      detail: 'Revision 4',
      updateAvailable: ['content/open.md'],
    });

    expect(useServicesSyncStore.getState().statuses['site-a']).toEqual({
      status: 'synced',
      detail: 'Revision 4',
      updateAvailable: ['content/open.md'],
    });
  });
});
