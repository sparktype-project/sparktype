import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TurnstileWidget } from '../TurnstileWidget';
import {
  TURNSTILE_LOAD_FAILED_MESSAGE,
  TURNSTILE_SCRIPT_URL,
  TURNSTILE_TEST_SITE_KEY,
  resetTurnstileLoaderForTests,
  type TurnstileApi,
} from '../turnstileLoader';

function clearScripts() {
  for (const script of document.querySelectorAll('script[src*="challenges.cloudflare.com"]')) {
    script.remove();
  }
}

function turnstileScript(): HTMLScriptElement {
  const script = document.querySelector<HTMLScriptElement>(
    `script[src^="${TURNSTILE_SCRIPT_URL.split('?')[0]}"]`,
  );
  if (!script) throw new Error('Turnstile script was not added');
  return script;
}

function fakeTurnstile() {
  return {
    render: vi.fn().mockReturnValue('widget-1'),
    reset: vi.fn(),
    remove: vi.fn(),
  };
}

describe('TurnstileWidget', () => {
  beforeEach(() => {
    resetTurnstileLoaderForTests();
    clearScripts();
    delete window.turnstile;
  });

  afterEach(() => {
    resetTurnstileLoaderForTests();
    clearScripts();
    delete window.turnstile;
  });

  test('loads the Cloudflare script once for every widget on the page', () => {
    render(
      <>
        <TurnstileWidget onToken={vi.fn()} />
        <TurnstileWidget onToken={vi.fn()} />
      </>,
    );

    expect(
      document.querySelectorAll('script[src^="https://challenges.cloudflare.com/turnstile"]'),
    ).toHaveLength(1);
    expect(turnstileScript().src).toContain('render=explicit');
  });

  test('renders with the test site key and passes the token up', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();

    render(<TurnstileWidget onToken={onToken} />);

    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
    const [container, options] = api.render.mock.calls[0] as [
      HTMLElement,
      { sitekey: string; callback: (token: string) => void },
    ];
    expect(container).toBe(screen.getByTestId('turnstile-widget'));
    expect(options.sitekey).toBe(TURNSTILE_TEST_SITE_KEY);

    act(() => options.callback('token-1'));
    expect(onToken).toHaveBeenCalledWith('token-1');
  });

  test('says so when the script cannot load and clears the token', async () => {
    const onToken = vi.fn();
    render(<TurnstileWidget onToken={onToken} />);

    act(() => {
      turnstileScript().dispatchEvent(new Event('error'));
    });

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenCalledWith(null);
  });

  test('a new reset key discards the used token', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();
    const { rerender } = render(<TurnstileWidget onToken={onToken} resetKey={0} />);

    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));

    rerender(<TurnstileWidget onToken={onToken} resetKey={1} />);

    await waitFor(() => expect(api.reset).toHaveBeenCalledWith('widget-1'));
    expect(onToken).toHaveBeenLastCalledWith(null);
  });
});
