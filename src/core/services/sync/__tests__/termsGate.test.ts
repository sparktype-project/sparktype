import { describe, expect, test, vi } from 'vitest';
import { ServiceError } from '../serviceClient';
import {
  onTermsAccepted,
  onTermsNotAccepted,
  reportTermsAccepted,
  reportTermsNotAccepted,
  reportTermsRefusal,
} from '../termsGate';

describe('termsGate', () => {
  test('a refusal carries who caused it: a person or the background sync', () => {
    const heard = vi.fn();
    const stop = onTermsNotAccepted(heard);

    reportTermsNotAccepted();
    reportTermsNotAccepted('background');

    expect(heard.mock.calls).toEqual([['user'], ['background']]);
    stop();
  });

  test('only a terms refusal is reported, and the caller learns whether it was', () => {
    const heard = vi.fn();
    const stop = onTermsNotAccepted(heard);

    expect(reportTermsRefusal(new ServiceError('terms_not_accepted', 403))).toBe(true);
    expect(reportTermsRefusal(new ServiceError('server', 500))).toBe(false);
    expect(reportTermsRefusal(new Error('plain'))).toBe(false);
    expect(reportTermsRefusal(null)).toBe(false);

    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  test('acceptance is its own signal, so blocked sync can resume', () => {
    const heard = vi.fn();
    const stop = onTermsAccepted(heard);

    reportTermsAccepted();
    expect(heard).toHaveBeenCalledTimes(1);

    stop();
    reportTermsAccepted();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('a listener that throws does not stop the others or the caller', () => {
    const heard = vi.fn();
    const stopBad = onTermsNotAccepted(() => {
      throw new Error('listener failed');
    });
    const stopGood = onTermsNotAccepted(heard);

    expect(() => reportTermsNotAccepted()).not.toThrow();
    expect(heard).toHaveBeenCalledTimes(1);

    stopBad();
    stopGood();
  });
});
