import { commitMove } from '../commitMove';

describe('commitMove', () => {
  test('saves first, then moves, then follows the page', async () => {
    const calls: string[] = [];
    await commitMove({
      saveFirst: async () => { calls.push('save'); },
      move: async () => { calls.push('move'); },
      isStillHere: () => true,
      follow: () => { calls.push('follow'); },
    });
    expect(calls).toEqual(['save', 'move', 'follow']);
  });

  test('does not follow when the person has already left', async () => {
    const follow = vi.fn();
    await commitMove({ move: async () => {}, isStillHere: () => false, follow });
    expect(follow).not.toHaveBeenCalled();
  });

  test('a failed save stops before anything moves, and says so', async () => {
    const move = vi.fn();
    await expect(commitMove({ saveFirst: async () => { throw new Error('nope'); }, move, isStillHere: () => true })).rejects.toThrow("Your changes couldn't be saved, so nothing was moved.");
    expect(move).not.toHaveBeenCalled();
  });

  test('a failed move never follows', async () => {
    const follow = vi.fn();
    await expect(commitMove({ move: async () => { throw new Error('boom'); }, isStillHere: () => true, follow })).rejects.toThrow('boom');
    expect(follow).not.toHaveBeenCalled();
  });

  test('works with no save and no follow (a drag in Menus)', async () => {
    const move = vi.fn(async () => {});
    await commitMove({ move, isStillHere: () => true });
    expect(move).toHaveBeenCalledTimes(1);
  });
});
