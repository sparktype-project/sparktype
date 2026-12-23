import { act, render } from '@testing-library/react';
import Loader from '../Loader';

describe('Loader', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('keeps changing colour while shown, and stops its timer when removed', () => {
    const { unmount } = render(<Loader />);
    act(() => vi.advanceTimersByTime(1_000));
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
