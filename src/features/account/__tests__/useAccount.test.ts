import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthError, setAuthClient, type AuthAccount } from '@/core/services/sync/authClient';
import { useAccount } from '../useAccount';

const auth = {
  signUp: vi.fn(),
  signIn: vi.fn(),
  sendMagicLink: vi.fn(),
  resendVerification: vi.fn(),
  changePassword: vi.fn(),
  addPassword: vi.fn(),
  revokeOtherSessions: vi.fn(),
  updateName: vi.fn(),
  getAccount: vi.fn(),
  acceptTerms: vi.fn(),
  setMarketing: vi.fn(),
  requestExport: vi.fn(),
  getExport: vi.fn(),
  deleteAccount: vi.fn(),
  restoreAccount: vi.fn(),
};

const ACCOUNT: AuthAccount = {
  email: 'alex@example.com',
  name: 'Alex',
  emailVerified: true,
  hasPassword: true,
  recentSignIn: true,
  termsAccepted: true,
  termsVersion: '2026-12-13',
  marketingSubscribed: false,
};

describe('useAccount', () => {
  beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
    auth.getAccount.mockResolvedValue(ACCOUNT);
    setAuthClient(auth);
  });

  afterEach(() => {
    setAuthClient(null);
  });

  test('a silent reload keeps the ready state while the request is in flight', async () => {
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    let resolveAccount!: (account: AuthAccount) => void;
    auth.getAccount.mockReturnValueOnce(
      new Promise<AuthAccount>((resolve) => {
        resolveAccount = resolve;
      }),
    );

    let reloading!: Promise<void>;
    act(() => {
      reloading = result.current.reload({ silent: true });
    });

    expect(result.current.status).toBe('ready');

    const renamed = { ...ACCOUNT, name: 'Alexandra' };
    await act(async () => {
      resolveAccount(renamed);
      await reloading;
    });

    expect(result.current.account).toEqual(renamed);
    expect(result.current.status).toBe('ready');
  });

  test('a silent reload failure keeps the account and its ready state', async () => {
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    auth.getAccount.mockRejectedValueOnce(new AuthError('server'));

    await act(async () => {
      await result.current.reload({ silent: true });
    });

    expect(result.current.status).toBe('ready');
    expect(result.current.account).toEqual(ACCOUNT);
    expect(result.current.error).toBeNull();
  });

  test('a slow earlier request cannot overwrite a newer answer', async () => {
    const { result } = renderHook(() => useAccount());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    let resolveFirst!: (account: AuthAccount) => void;
    let resolveSecond!: (account: AuthAccount) => void;
    auth.getAccount
      .mockReturnValueOnce(
        new Promise<AuthAccount>((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<AuthAccount>((resolve) => {
          resolveSecond = resolve;
        }),
      );

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.reload();
      second = result.current.reload();
    });

    const newer = { ...ACCOUNT, name: 'Newer' };
    await act(async () => {
      resolveSecond(newer);
      await second;
    });
    expect(result.current.account).toEqual(newer);

    const older = { ...ACCOUNT, name: 'Older' };
    await act(async () => {
      resolveFirst(older);
      await first;
    });
    expect(result.current.account).toEqual(newer);
  });
});
