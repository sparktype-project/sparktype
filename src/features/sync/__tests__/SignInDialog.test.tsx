import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AuthError,
  BREACHED_PASSWORD_MESSAGE,
  CAPTCHA_FAILED_MESSAGE,
  setAuthClient,
  type AuthAccount,
} from '@/core/services/sync/authClient';
import { buildAccountCallbackUrl, parseSignInReturn } from '../signInReturn';
import { formatAccountDate } from '../accountDates';
import { requestMagicLink, SignInDialog, THROTTLED_NOTICE } from '../SignInDialog';

const { refreshMock, accountState, publicConfig } = vi.hoisted(() => ({
  refreshMock: vi.fn().mockResolvedValue(undefined),
  accountState: { status: 'signed-in' as string },
  publicConfig: { signUp: 'open' as 'open' | 'invite' },
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: Object.assign(
    (selector: (state: { status: string }) => unknown) => selector({ status: accountState.status }),
    { getState: () => ({ refresh: refreshMock, status: accountState.status }) },
  ),
}));

vi.mock('@/core/services/sync/usePublicConfig', () => ({
  usePublicConfig: () => ({ signUp: publicConfig.signUp }),
}));

vi.mock('../TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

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

type DialogProps = ComponentProps<typeof SignInDialog>;

function renderDialog(props: Partial<DialogProps> = {}) {
  return render(<SignInDialog open onOpenChange={vi.fn()} {...props} />);
}

/** The mocked widget hands a token over when its button is clicked. */
async function primeCaptcha(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
}

/** Tick the required sign-up terms box. */
async function tickTerms(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox', { name: 'I agree to the terms and privacy policy' }));
}

async function signInAs(
  email: string,
  password: string,
  user = userEvent.setup(),
) {
  await primeCaptcha(user);
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return user;
}

describe('SignInDialog', () => {
  beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
    setAuthClient(auth);
    refreshMock.mockClear();
    accountState.status = 'signed-in';
    publicConfig.signUp = 'open';
  });

  afterEach(() => {
    vi.useRealTimers();
    setAuthClient(null);
  });

  test('starts with the email alone and a button for each way to sign in', () => {
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Forgot password?' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with a password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create an account' })).toBeInTheDocument();
    expect(screen.getByText('Protected by Cloudflare Turnstile')).toBeInTheDocument();
  });

  test('choosing a password reveals the password field, Sign in and Forgot password?', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  test('Email me a sign-in link never shows a password field', async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');

    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(auth.sendMagicLink).toHaveBeenCalledTimes(1);
  });

  test('moves focus to the heading when a screen opens', async () => {
    renderDialog();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Sign in' })).toHaveFocus(),
    );
  });

  test('signs in with the password, refreshes the account and closes', async () => {
    const onOpenChange = vi.fn();
    const onSignedIn = vi.fn();
    auth.signIn.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({ onOpenChange, onSignedIn });
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    await signInAs('alex@example.com', 'longenough');

    expect(auth.signIn).toHaveBeenCalledWith({
      email: 'alex@example.com',
      password: 'longenough',
      captchaToken: 'captcha-token',
    });
    await waitFor(() => expect(refreshMock).toHaveBeenCalledWith({ force: true }));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('keeps the dialog open when the account still looks signed out after sign-in', async () => {
    const onOpenChange = vi.fn();
    const onSignedIn = vi.fn();
    auth.signIn.mockResolvedValue(undefined);
    accountState.status = 'unreachable';
    renderDialog({ onOpenChange, onSignedIn });
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough');

    expect(
      await screen.findByText(
        "We couldn't confirm your sign-in. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('a wrong password shows the notice above the fields and marks the password', async () => {
    auth.signIn.mockRejectedValue(new AuthError('invalid_credentials'));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'wrong');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Email or password is incorrect');
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveAttribute('aria-describedby', 'sign-in-form-error');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('too many attempts makes the sign-in button inactive and the link primary', async () => {
    auth.signIn.mockRejectedValue(new AuthError('too_many_attempts'));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough');

    expect(
      await screen.findByText(
        'Too many attempts. Try again in a few minutes, or email yourself a sign-in link.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toHaveClass(
      'bg-primary',
    );
  });

  test('creates an account, checks the password length, then asks the person to verify', async () => {
    const onSent = vi.fn();
    auth.signUp.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({ onSent });

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByText('At least 10 characters')).toBeInTheDocument();
    await primeCaptcha(user);

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'short');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(auth.signUp).toHaveBeenCalledWith({
        email: 'alex@example.com',
        password: 'longenough',
        name: 'alex',
        callbackURL: window.location.origin,
        captchaToken: 'captcha-token',
        acceptTerms: true,
        marketing: false,
      }),
    );
    expect(
      await screen.findByText('We sent a link to alex@example.com. Open it to verify your account.'),
    ).toBeInTheDocument();
    expect(onSent).toHaveBeenCalledWith('alex@example.com');
  });

  test('the create-account button waits for the required terms box', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');

    const submit = screen.getByRole('button', { name: 'Create account' });
    expect(submit).toBeDisabled();

    const terms = screen.getByRole('checkbox', {
      name: 'I agree to the terms and privacy policy',
    });
    expect(screen.getByRole('link', { name: 'terms' })).toHaveAttribute(
      'href',
      'https://sparktype.org/terms',
    );
    expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
      'href',
      'https://sparktype.org/privacy',
    );
    for (const link of screen.getAllByRole('link', { name: /terms|privacy policy/ })) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }

    await user.click(terms);
    expect(submit).not.toBeDisabled();
  });

  test('the marketing box starts unticked and is sent as false unless chosen', async () => {
    auth.signUp.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    const marketing = screen.getByRole('checkbox', { name: 'Email me product news and tips' });
    expect(marketing).toHaveAttribute('aria-checked', 'false');

    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledTimes(1));
    expect(auth.signUp.mock.calls[0][0]).toMatchObject({ marketing: false });
  });

  test('a ticked marketing box is sent as true', async () => {
    auth.signUp.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(
      screen.getByRole('checkbox', { name: 'Email me product news and tips' }),
    );
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(auth.signUp).toHaveBeenCalledWith(
        expect.objectContaining({ acceptTerms: true, marketing: true }),
      ),
    );
  });

  test('a TERMS_REQUIRED refusal says to accept the terms', async () => {
    auth.signUp.mockRejectedValue(new AuthError('terms_required'));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Accept the terms to create an account')).toBeInTheDocument();
  });

  test('shows the breach message verbatim under the password field', async () => {
    auth.signUp.mockRejectedValue(new AuthError('password_breached'));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText(BREACHED_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });

  test('resends the verification email once the cooldown counts down', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.signUp.mockResolvedValue(undefined);
    auth.resendVerification.mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByText(/Open it to verify your account/);

    // The service holds a repeat for 60 seconds; the label counts it down.
    const cooling = screen.getByRole('button', { name: 'Resend email (60)' });
    expect(cooling).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const resend = screen.getByRole('button', { name: 'Resend email' });
    expect(resend).not.toBeDisabled();
    await user.click(resend);

    await waitFor(() =>
      expect(auth.resendVerification).toHaveBeenCalledWith({
        email: 'alex@example.com',
        callbackURL: window.location.origin,
      }),
    );
    expect(await screen.findByText('Email sent')).toBeInTheDocument();
  });

  test('an unverified sign-in asks the person to verify and starts the resend cooldown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.signIn.mockRejectedValue(new AuthError('email_not_verified'));
    auth.resendVerification.mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough', user);

    expect(
      await screen.findByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('We sent a link to alex@example.com when you created your account.'),
    ).toBeInTheDocument();
    // The failed sign-in sent the email, so Resend is held for the service's 60 seconds.
    expect(screen.getByRole('button', { name: 'Resend email (60)' })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const resend = screen.getByRole('button', { name: 'Resend email' });
    expect(resend).toHaveClass('bg-primary');
    await user.click(resend);
    await waitFor(() => expect(auth.resendVerification).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('the verify-email gate offers Not now instead of Back to sign in', async () => {
    const onOpenChange = vi.fn();
    renderDialog({ mode: 'verify-email', initialEmail: 'alex@example.com', onOpenChange });

    expect(
      screen.getByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to sign in' })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Not now' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('emails a sign-in link with both callback URLs and moves to the link-sent screen', async () => {
    const onSent = vi.fn();
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({ onSent });

    await user.type(screen.getByLabelText('Email'), '  alex@example.com  ');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('We sent a sign-in link to alex@example.com. It works for 5 minutes.'),
    ).toBeInTheDocument();
    expect(onSent).toHaveBeenCalledWith('alex@example.com', { forgotPassword: false });
    expect(screen.getByRole('button', { name: /Resend link/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use a different email' })).toBeInTheDocument();

    const call = auth.sendMagicLink.mock.calls[0][0] as {
      email: string;
      callbackURL: string;
      errorCallbackURL: string;
    };
    expect(call.email).toBe('alex@example.com');
    expect(call.callbackURL).toBe(window.location.origin);
    const errorUrl = new URL(call.errorCallbackURL);
    errorUrl.searchParams.set('error', 'INVALID_TOKEN');
    expect(parseSignInReturn({ search: errorUrl.search, hash: errorUrl.hash })).toEqual({
      expired: true,
      verificationExpired: false,
      forgotPassword: false,
    });
  });

  test('Forgot password? emails a sign-in link with the typed address', async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));

    await waitFor(() => expect(auth.sendMagicLink).toHaveBeenCalledTimes(1));
    expect(
      (auth.sendMagicLink.mock.calls[0][0] as { callbackURL: string }).callbackURL,
    ).toBe(buildAccountCallbackUrl(window.location.origin, { forgot: true }));
    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
  });

  test('Resend link keeps the account callback for a forgotten password', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await screen.findByText('We sent a sign-in link to alex@example.com. It works for 5 minutes.');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Resend link' }));

    await waitFor(() => expect(auth.sendMagicLink).toHaveBeenCalledTimes(2));
    expect(
      (auth.sendMagicLink.mock.calls[1][0] as { callbackURL: string }).callbackURL,
    ).toBe(buildAccountCallbackUrl(window.location.origin, { forgot: true }));
  });

  test('blocks a link request for an email that does not look right', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(auth.sendMagicLink).not.toHaveBeenCalled();
    expect(
      screen.getByText("That doesn't look like an email address. Try name@example.com."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });

  test('switches between sign in and create account in both directions', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('Use a different email returns to the form with the address kept', async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await screen.findByRole('heading', { name: 'Check your email' });

    await user.click(screen.getByRole('button', { name: 'Use a different email' }));

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('alex@example.com');
  });

  test('the expired state explains the link and prefills the last email', async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({ initialState: 'expired', initialEmail: 'alex@example.com' });

    expect(screen.getByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Sign-in links only work for a short time, and once. We can send you a new one.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('alex@example.com');

    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a new link' }));
    await waitFor(() => expect(auth.sendMagicLink).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
  });

  test('an expired forgot-password link offers a new link that keeps the account callback', async () => {
    const onSent = vi.fn();
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({
      initialState: 'expired-forgot',
      initialEmail: 'alex@example.com',
      onSent,
    });

    expect(screen.getByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a new link' }));

    await waitFor(() => expect(auth.sendMagicLink).toHaveBeenCalledTimes(1));
    expect(
      (auth.sendMagicLink.mock.calls[0][0] as { callbackURL: string }).callbackURL,
    ).toBe(buildAccountCallbackUrl(window.location.origin, { forgot: true }));
    expect(onSent).toHaveBeenCalledWith('alex@example.com', { forgotPassword: true });
  });

  test('Escape closes and reports the close', async () => {
    const onOpenChange = vi.fn();
    const onClose = vi.fn();
    renderDialog({ onOpenChange, onClose });

    await userEvent.setup().keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onClose).toHaveBeenCalled();
  });

  test('keeps Sign in and Email me a sign-in link inactive until Turnstile hands over a token', async () => {
    const user = userEvent.setup();
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeDisabled();

    await primeCaptcha(user);

    expect(screen.getByRole('button', { name: 'Sign in' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).not.toBeDisabled();
  });

  test('shows the captcha message on sign-in', async () => {
    auth.signIn.mockRejectedValue(new AuthError('captcha'));
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough');

    expect(await screen.findByText(CAPTCHA_FAILED_MESSAGE)).toBeInTheDocument();
  });

  test('shows the captcha message when creating an account', async () => {
    auth.signUp.mockRejectedValue(new AuthError('captcha'));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText(CAPTCHA_FAILED_MESSAGE)).toBeInTheDocument();
  });

  test('shows the captcha message when asking for a magic link', async () => {
    auth.sendMagicLink.mockRejectedValue(new AuthError('captcha'));
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(await screen.findByText(CAPTCHA_FAILED_MESSAGE)).toBeInTheDocument();
  });

  test('the link-sent screen renders its own widget and Resend waits for a token', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await screen.findByText('We sent a sign-in link to alex@example.com. It works for 5 minutes.');

    // The first send used the token; the screen must ask for a new one and gate Resend on it.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    const resend = screen.getByRole('button', { name: 'Resend link' });
    expect(resend).toBeDisabled();

    await primeCaptcha(user);
    expect(screen.getByRole('button', { name: 'Resend link' })).not.toBeDisabled();
  });

  test('the verification-expired resend refuses an address that does not look right', async () => {
    const user = userEvent.setup();
    renderDialog({ initialState: 'verification-expired', initialEmail: 'not-an-email' });

    await user.click(screen.getByRole('button', { name: 'Resend email' }));

    expect(auth.resendVerification).not.toHaveBeenCalled();
    expect(
      screen.getByText("That doesn't look like an email address. Try name@example.com."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });

  test('a failed verification link opens the verification-expired state with a resend', async () => {
    auth.resendVerification.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog({ initialState: 'verification-expired', initialEmail: 'alex@example.com' });

    expect(
      screen.getByRole('heading', { name: 'This verification link has expired' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Verification links only work for a short time, and once. We can send you a new one.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('alex@example.com');

    await user.click(screen.getByRole('button', { name: 'Resend email' }));

    await waitFor(() =>
      expect(auth.resendVerification).toHaveBeenCalledWith({
        email: 'alex@example.com',
        callbackURL: window.location.origin,
      }),
    );
    expect(await screen.findByText('Email sent')).toBeInTheDocument();
  });

  test('clearing the throttle on an edit lets the person try again', async () => {
    auth.signIn.mockRejectedValue(new AuthError('too_many_attempts'));
    const user = userEvent.setup();
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough');
    expect(await screen.findByText(THROTTLED_NOTICE)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'a');
    expect(screen.queryByText(THROTTLED_NOTICE)).not.toBeInTheDocument();

    await primeCaptcha(user);
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toBeDisabled();
  });

  test('a Retry-After throttle survives an edit and re-enables Sign in when it expires', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.signIn.mockRejectedValue(
      new AuthError('too_many_attempts', 429, { retryAfter: 5 }),
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough', user);
    expect(await screen.findByText(THROTTLED_NOTICE)).toBeInTheDocument();

    // An edit cannot cancel a server-imposed wait.
    await user.type(screen.getByLabelText('Email'), 'a');
    expect(screen.getByText(THROTTLED_NOTICE)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(screen.queryByText(THROTTLED_NOTICE)).not.toBeInTheDocument();
    await primeCaptcha(user);
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toBeDisabled();
  });

  test('a Retry-After of zero still shows the too-many-attempts notice', async () => {
    auth.signIn.mockRejectedValue(
      new AuthError('too_many_attempts', 429, { retryAfter: 0 }),
    );
    renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'longenough');

    expect(await screen.findByText(THROTTLED_NOTICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  test('the verify-email gate fetches the email and shows Resend once it has one', async () => {
    const account: AuthAccount = {
      email: 'alex@example.com',
      name: 'Alex',
      emailVerified: false,
      hasPassword: true,
      recentSignIn: false,
      termsAccepted: true,
      termsVersion: '2026-12-13',
      marketingSubscribed: false,
    };
    auth.getAccount.mockResolvedValue(account);
    renderDialog({ mode: 'verify-email' });

    expect(
      await screen.findByText(
        'We sent a link to alex@example.com when you created your account.',
      ),
    ).toBeInTheDocument();
    expect(auth.getAccount).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Resend email/ })).toBeInTheDocument();
  });

  test('typing an address during a slow lookup does not leave Resend disabled', async () => {
    let resolveAccount!: (account: AuthAccount) => void;
    auth.getAccount.mockReturnValue(
      new Promise<AuthAccount>((resolve) => {
        resolveAccount = resolve;
      }),
    );
    const user = userEvent.setup();
    renderDialog({ initialState: 'verification-expired' });

    await waitFor(() => expect(auth.getAccount).toHaveBeenCalledTimes(1));
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');

    expect(screen.getByRole('button', { name: 'Resend email' })).not.toBeDisabled();

    await act(async () => {
      resolveAccount({
        email: 'someone@example.com',
        name: 'Someone',
        emailVerified: false,
        hasPassword: true,
        termsAccepted: true,
        termsVersion: '2026-12-13',
        marketingSubscribed: false,
      });
    });
  });

  test('the verify-email gate hides Resend while there is no address', async () => {
    auth.getAccount.mockRejectedValue(new AuthError('offline'));
    renderDialog({ mode: 'verify-email' });

    expect(
      await screen.findByText('Check your email for the verification link we sent.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(auth.getAccount).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: /Resend email/ })).not.toBeInTheDocument();
  });

  test('a pending deletion names the date and points at the emailed restore link', async () => {
    const purgeAt = '2026-12-27T12:00:00.000Z';
    auth.signIn.mockRejectedValue(new AuthError('account_pending_deletion', 403, { purgeAt }));
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'a good password', user);

    expect(
      await screen.findByText(
        `Your account is scheduled for deletion on ${formatAccountDate(purgeAt)}`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Check your email for the link to restore it'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('We have sent you a new restore link if one was due'),
    ).toBeInTheDocument();
    // The failed sign-in already re-sent the link if one was due, so there is no second request.
    expect(screen.queryByRole('button', { name: /restore link/i })).not.toBeInTheDocument();
    expect(auth.sendMagicLink).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/scheduled for deletion/)).not.toBeInTheDocument();
  });

  test('a pending deletion without a date still reads correctly', async () => {
    auth.signIn.mockRejectedValue(new AuthError('account_pending_deletion', 403));
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: 'Sign in with a password' }));

    await signInAs('alex@example.com', 'a good password', user);

    expect(await screen.findByText('Your account is scheduled for deletion')).toBeInTheDocument();
    expect(
      screen.getByText('Check your email for the link to restore it'),
    ).toBeInTheDocument();
  });
  test('invite mode signed out shows coming soon, then opens sign-in without a create-account option', async () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-out';
    const user = userEvent.setup();
    renderDialog();

    expect(
      screen.getByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with a password' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  test('invite mode keeps the check-your-email copy neutral after a magic link', async () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-out';
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));
    await user.type(screen.getByLabelText('Email'), 'person@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(
      screen.getByText("If this address can sign in, we've sent you a link"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/We sent a sign-in link/)).not.toBeInTheDocument();
    expect(screen.queryByText(/verify your account/)).not.toBeInTheDocument();
  });

  test('invite mode leaves signed-in people on the normal sign-in screen', () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-in';
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).not.toBeInTheDocument();
  });

  test('an invitation can create an account in invite mode, returning to the invitation', async () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-out';
    auth.signUp.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const returnTo = 'https://app.example/#/invite/invite-1';
    renderDialog({ allowSignUp: true, returnTo });

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText(/Cloud hosting and sync are invite only/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create an account' }));

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    await primeCaptcha(user);
    await user.type(screen.getByLabelText('Email'), 'invited@example.com');
    await user.type(screen.getByLabelText('Password'), 'longenough');
    await tickTerms(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(auth.signUp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'invited@example.com',
          callbackURL: returnTo,
          acceptTerms: true,
        }),
      ),
    );
  });

  test('an invitation can open the create-account form directly in invite mode', () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-out';
    renderDialog({
      allowSignUp: true,
      initialScreen: 'create-account',
      returnTo: 'https://app.example/#/invite/invite-1',
    });

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
  });

  test('a magic link from an invitation returns to the invitation', async () => {
    publicConfig.signUp = 'invite';
    accountState.status = 'signed-out';
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const returnTo = 'https://app.example/#/invite/invite-1';
    renderDialog({ allowSignUp: true, returnTo });

    await user.type(screen.getByLabelText('Email'), 'invited@example.com');
    await primeCaptcha(user);
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    await waitFor(() =>
      expect(auth.sendMagicLink).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'invited@example.com',
          callbackURL: returnTo,
        }),
      ),
    );
  });
});

describe('requestMagicLink', () => {
  beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
    setAuthClient(auth);
  });

  afterEach(() => {
    setAuthClient(null);
  });

  test('asks the auth client for a link with the expired-link return', async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);

    await requestMagicLink('alex@example.com', 'https://editor.example');

    expect(auth.sendMagicLink).toHaveBeenCalledTimes(1);
    const call = auth.sendMagicLink.mock.calls[0][0] as {
      email: string;
      callbackURL: string;
      errorCallbackURL: string;
    };
    expect(call.email).toBe('alex@example.com');
    expect(call.callbackURL).toBe('https://editor.example');
    expect(new URL(call.errorCallbackURL).hash).toBe('#/?sparktype_signin=expired');
  });

  test("defaults the callback to this page's origin", async () => {
    auth.sendMagicLink.mockResolvedValue(undefined);

    await requestMagicLink('alex@example.com');

    expect((auth.sendMagicLink.mock.calls[0][0] as { callbackURL: string }).callbackURL).toBe(
      window.location.origin,
    );
  });
});
