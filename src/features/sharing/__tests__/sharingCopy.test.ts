import { describe, expect, test } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { serviceErrorMessage } from '../sharingCopy';

describe('serviceErrorMessage', () => {
  test('returns the service message for a ServiceError', () => {
    expect(serviceErrorMessage(new ServiceError('already_member', 409), 'Fallback')).toBe(
      'That person is already an editor on this site.',
    );
  });

  test('returns the fallback for a plain Error instead of browser text', () => {
    expect(serviceErrorMessage(new Error('Failed to fetch'), 'Fallback')).toBe('Fallback');
  });

  test('returns the fallback for any other failure', () => {
    expect(serviceErrorMessage('offline', 'Fallback')).toBe('Fallback');
    expect(serviceErrorMessage(null, 'Fallback')).toBe('Fallback');
    expect(serviceErrorMessage({ message: 'raw' }, 'Fallback')).toBe('Fallback');
  });
});
