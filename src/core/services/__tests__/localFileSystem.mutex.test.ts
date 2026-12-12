import { resetIndexedDbForTests } from '@/test/support/storage';
import {
  getSiteContentFiles,
  runExclusiveForSite,
  saveContentFile,
} from '../localFileSystem.service';

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('runExclusiveForSite', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  test('concurrent operations on one site are serialised and ordered', async () => {
    const order: string[] = [];

    const first = runExclusiveForSite('mutex-order', async () => {
      order.push('first:start');
      await tick();
      order.push('first:end');
    });
    const second = runExclusiveForSite('mutex-order', async () => {
      order.push('second');
    });

    await Promise.all([first, second]);
    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });

  test('the write functions themselves take the lock, so concurrent saves keep both files', async () => {
    await Promise.all([
      saveContentFile(
        'mutex-content',
        'content/first.md',
        '---\ntitle: First\nlayout: page\n---\n\nfirst body',
      ),
      saveContentFile(
        'mutex-content',
        'content/second.md',
        '---\ntitle: Second\nlayout: page\n---\n\nsecond body',
      ),
    ]);

    const stored = await getSiteContentFiles('mutex-content');
    expect(stored.map((file) => file.path).sort()).toEqual([
      'content/first.md',
      'content/second.md',
    ]);
  });

  test('a throwing operation releases the lock for the next caller', async () => {
    await expect(
      runExclusiveForSite('mutex-failure', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    await expect(
      runExclusiveForSite('mutex-failure', async () => 'after the failure'),
    ).resolves.toBe('after the failure');
  });

  test('different sites do not block each other', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    let blockedSettled = false;
    const blocked = runExclusiveForSite('mutex-blocked', async () => {
      await gate;
      return 'blocked';
    });
    void blocked.then(() => {
      blockedSettled = true;
    });

    const free = runExclusiveForSite('mutex-free', async () => 'free');
    await expect(free).resolves.toBe('free');

    await tick();
    expect(blockedSettled).toBe(false);

    release();
    await expect(blocked).resolves.toBe('blocked');
  });
});
