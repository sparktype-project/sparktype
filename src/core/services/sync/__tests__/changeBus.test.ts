import { emitSiteChange, onSiteChange, withChangeEventsSuppressed, type SiteChangeReason } from '../changeBus';

type Received = [string, SiteChangeReason];

function record(listener?: (siteId: string, reason: SiteChangeReason) => void) {
  const received: Received[] = [];
  const unsubscribe = onSiteChange((siteId, reason) => {
    received.push([siteId, reason]);
    listener?.(siteId, reason);
  });
  return { received, unsubscribe };
}

describe('changeBus', () => {
  test('a listener receives the site id and reason', () => {
    const { received, unsubscribe } = record();

    emitSiteChange('site-a', 'content');

    unsubscribe();
    expect(received).toEqual([['site-a', 'content']]);
  });

  test('the unsubscribe function stops delivery', () => {
    const { received, unsubscribe } = record();

    emitSiteChange('site-a', 'manifest');
    unsubscribe();
    emitSiteChange('site-a', 'image');

    expect(received).toEqual([['site-a', 'manifest']]);
  });

  test('one throwing listener does not stop the others', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const good = record();
    const unsubscribeBad = onSiteChange(() => {
      throw new Error('listener exploded');
    });

    expect(() => emitSiteChange('site-b', 'data')).not.toThrow();

    unsubscribeBad();
    good.unsubscribe();
    expect(good.received).toEqual([['site-b', 'data']]);
    errorSpy.mockRestore();
  });

  test('suppressed changes are dropped and resume afterwards', async () => {
    const { received, unsubscribe } = record();

    await withChangeEventsSuppressed(async () => {
      emitSiteChange('site-a', 'content');
      emitSiteChange('site-a', 'image');
    });
    emitSiteChange('site-a', 'manifest');

    unsubscribe();
    expect(received).toEqual([['site-a', 'manifest']]);
  });

  test('nested suppression stays active until the outermost call returns', async () => {
    const { received, unsubscribe } = record();

    await withChangeEventsSuppressed(async () => {
      await withChangeEventsSuppressed(async () => {
        emitSiteChange('site-a', 'content');
      });
      emitSiteChange('site-a', 'data');
    });
    emitSiteChange('site-a', 'site');

    unsubscribe();
    expect(received).toEqual([['site-a', 'site']]);
  });

  test('concurrent suppressed calls do not re-enable events early', async () => {
    const { received, unsubscribe } = record();
    let releaseSecond: (() => void) | null = null;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const first = withChangeEventsSuppressed(async () => {
      await secondGate;
    });
    const second = withChangeEventsSuppressed(async () => {
      await Promise.resolve();
    });

    await second;
    emitSiteChange('site-a', 'content');
    releaseSecond!();
    await first;
    emitSiteChange('site-a', 'data');

    unsubscribe();
    expect(received).toEqual([['site-a', 'data']]);
  });

  test('events resume after the suppressed work throws', async () => {
    const { received, unsubscribe } = record();

    await expect(
      withChangeEventsSuppressed(async () => {
        emitSiteChange('site-a', 'content');
        throw new Error('write failed');
      })
    ).rejects.toThrow('write failed');

    emitSiteChange('site-a', 'manifest');

    unsubscribe();
    expect(received).toEqual([['site-a', 'manifest']]);
  });
});
