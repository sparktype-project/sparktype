import { sha256Hex } from '@/core/services/sync/hash';

describe('sha256Hex', () => {
  it('hashes bytes to lowercase hex', async () => {
    const hash = await sha256Hex(new TextEncoder().encode('abc'));
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes an empty input', async () => {
    const hash = await sha256Hex(new Uint8Array());
    expect(hash).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('returns the same hash for the same bytes', async () => {
    const bytes = new TextEncoder().encode('# Hello\n\nWorld');
    await expect(sha256Hex(bytes)).resolves.toBe(await sha256Hex(bytes));
  });

  it('hashes the exact bytes of a subarray', async () => {
    const full = new TextEncoder().encode('xxabcxx');
    const slice = full.subarray(2, 5);
    const hash = await sha256Hex(slice);
    expect(hash).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
