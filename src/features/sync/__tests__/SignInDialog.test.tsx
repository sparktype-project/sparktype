import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { parseSignInReturn } from '../signInReturn';
import { requestMagicLink, SignInDialog } from '../SignInDialog';

vi.mock('../engineInstance', () => ({
  getServiceBaseUrl: () => 'http://service.test',
}));

type DialogProps = ComponentProps<typeof SignInDialog>;

function renderDialog(props: Partial<DialogProps> = {}) {
  return render(<SignInDialog open onOpenChange={vi.fn()} {...props} />);
}

function lastRequestBody(): { email: string; callbackURL: string; errorCallbackURL: string } {
  const calls = vi.mocked(fetch).mock.calls;
  const [, init] = calls[calls.length - 1] as [string, RequestInit];
  return JSON.parse(String(init.body));
}

describe('SignInDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test('shows the enter-email copy and focuses the email field', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Sign in to Sparktype' })).toBeInTheDocument();
    expect(
      screen.getByText(
        "We'll email you a link to sign in. If you're new, it creates your account.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Email me a link' })).toBeInTheDocument();
    expect(
      screen.getByText("You don't need an account to use Sparktype on this device."),
    ).toBeInTheDocument();
  });

  test('uses the create-cloud title, body and return line', () => {
    renderDialog({ reason: 'create-cloud' });

    expect(
      screen.getByRole('dialog', { name: 'Sign in to create a cloud site' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "We'll email you a link to sign in. If you're new, it creates your account. You'll come back to this step.",
      ),
    ).toBeInTheDocument();
  });

  test('uses the move-to-cloud title', () => {
    renderDialog({ reason: 'move-to-cloud' });

    expect(
      screen.getByRole('dialog', { name: 'Sign in to move your site to Sparktype Cloud' }),
    ).toBeInTheDocument();
  });

  test('blocks the request for an email that does not look right and keeps the field focused', async () => {
    const user = userEvent.setup();
    renderDialog();

    const email = screen.getByLabelText('Email');
    await user.type(email, 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));

    expect(fetch).not.toHaveBeenCalled();
    expect(
      screen.getByText("That doesn't look like an email address. Try name@example.com."),
    ).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAttribute('aria-describedby', 'sign-in-email-error');
    expect(email).toHaveFocus();
  });

  test('shows the failure banner above the field, keeps the email and offers Try again', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('nope', { status: 500 }));
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(
      "We couldn't send the link. Check your connection and try again.",
    );
    expect(screen.getByLabelText('Email')).toHaveValue('person@example.com');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  test('a successful retry moves on to Check your email', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('nope', { status: 500 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByRole('dialog', { name: 'Check your email' }),
    ).toBeInTheDocument();
  });

  test('sends the email with both callback URLs and moves to Check your email', async () => {
    const onSent = vi.fn();
    const user = userEvent.setup();
    renderDialog({ onSent });

    await user.type(screen.getByLabelText('Email'), '  person@example.com  ');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));

    expect(
      await screen.findByRole('dialog', { name: 'Check your email' }),
    ).toBeInTheDocument();
    expect(screen.getByText('We sent a link to person@example.com.')).toBeInTheDocument();
    expect(onSent).toHaveBeenCalledWith('person@example.com');

    const body = lastRequestBody();
    expect(body.email).toBe('person@example.com');
    expect(body.callbackURL).toBe(window.location.origin);

    const errorUrl = new URL(body.errorCallbackURL);
    errorUrl.searchParams.set('error', 'INVALID_TOKEN');
    expect(parseSignInReturn({ search: errorUrl.search, hash: errorUrl.hash })).toEqual({
      expired: true,
    });
  });

  test('counts down the resend cooldown, then enables the button and keeps the help line', async () => {
    vi.useFakeTimers();
    renderDialog();

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'person@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    await act(async () => {});

    const help =
      'Nothing there? Check your spam folder. You can ask for another link in 30 seconds.';
    expect(screen.getByText(help)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send another link (30)' })).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(screen.getByRole('button', { name: 'Send another link (24)' })).toBeDisabled();
    expect(screen.getByText(help)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(24_000);
    });
    expect(screen.getByRole('button', { name: 'Send another link' })).toBeEnabled();
    expect(screen.getByText(help)).toBeInTheDocument();
  });

  test('Send another link asks for a new link and restarts the cooldown', async () => {
    vi.useFakeTimers();
    renderDialog();

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'person@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    await act(async () => {});

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send another link' }));
    await act(async () => {});

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Send another link (30)' })).toBeDisabled();
  });

  test('Use a different email returns to the form with the address kept', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a link' }));
    await user.click(await screen.findByRole('button', { name: 'Use a different email' }));

    expect(screen.getByRole('dialog', { name: 'Sign in to Sparktype' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('person@example.com');
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  test('the expired state explains the link and prefills the last email', () => {
    renderDialog({ initialState: 'expired', initialEmail: 'person@example.com' });

    expect(screen.getByRole('dialog', { name: 'This link has expired' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Sign-in links only work for a short time, and once. We can send you a new one.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('person@example.com');
    expect(screen.getByRole('button', { name: 'Email me a new link' })).toBeInTheDocument();
  });

  test('works without a known email in the expired state', () => {
    renderDialog({ initialState: 'expired' });

    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  test('Enter submits and Escape closes', async () => {
    const onOpenChange = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderDialog({ onOpenChange, onClose });

    await user.type(screen.getByLabelText('Email'), 'person@example.com{Enter}');

    expect(
      await screen.findByRole('dialog', { name: 'Check your email' }),
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('requestMagicLink', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('posts the email and callback URLs with credentials include', async () => {
    await requestMagicLink('person@example.com', 'https://editor.example');

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://service.test/api/auth/sign-in/magic-link');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');

    const body = JSON.parse(String(init.body));
    expect(body.email).toBe('person@example.com');
    expect(body.callbackURL).toBe('https://editor.example');

    const errorUrl = new URL(body.errorCallbackURL);
    expect(errorUrl.origin).toBe('https://editor.example');
    expect(errorUrl.hash).toBe('#/?sparktype_signin=expired');

    errorUrl.searchParams.set('error', 'INVALID_TOKEN');
    expect(parseSignInReturn({ search: errorUrl.search, hash: errorUrl.hash })).toEqual({
      expired: true,
    });
  });

  test("defaults the callback to this page's origin", async () => {
    await requestMagicLink('person@example.com');

    expect(lastRequestBody().callbackURL).toBe(window.location.origin);
  });

  test('rejects when the service refuses the request', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('nope', { status: 500 }));

    await expect(requestMagicLink('person@example.com')).rejects.toThrow(
      "couldn't send the link",
    );
  });
});
