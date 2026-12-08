import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SignInDialog } from '../SignInDialog';

vi.mock('../engineInstance', () => ({
  getServiceBaseUrl: () => 'http://service.test',
}));

function renderDialog() {
  return render(<SignInDialog open onOpenChange={vi.fn()} />);
}

describe('SignInDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('posts the email and callbackURL with credentials include and shows the inbox message', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email address'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Send sign-in link' }));

    expect(await screen.findByText('Check your inbox for the link.')).toBeInTheDocument();

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://service.test/api/auth/sign-in/magic-link');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'person@example.com',
      callbackURL: window.location.origin,
    });
  });

  test('shows a failure message when the request fails', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('nope', { status: 500 }));
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Email address'), 'person@example.com');
    await user.click(screen.getByRole('button', { name: 'Send sign-in link' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/could not send the link/i),
    );
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
  });
});
