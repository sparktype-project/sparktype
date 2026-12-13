import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TurnstileWidget } from '../TurnstileWidget';
import {
  TURNSTILE_LOAD_FAILED_MESSAGE,
  TURNSTILE_LOAD_TIMEOUT_MS,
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

function fakeTurnstile(token?: string) {
  return {
    render: vi.fn().mockImplementation(
      (
        _container: HTMLElement,
        options: { callback?: (value: string) => void },
      ) => {
        if (token) options.callback?.(token);
        return 'widget-1';
      },
    ),
    reset: vi.fn(),
    remove: vi.fn(),
  };
}

type WidgetOptions = {
  appearance?: string;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
  'timeout-callback'?: () => void;
};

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
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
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

  test('stays out of sight unless Cloudflare needs an interaction, and can be shown', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;

    const { unmount } = render(<TurnstileWidget onToken={vi.fn()} />);
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
    expect((api.render.mock.calls[0] as [HTMLElement, WidgetOptions])[1].appearance).toBe(
      'interaction-only',
    );
    unmount();

    render(<TurnstileWidget onToken={vi.fn()} appearance="always" />);
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(2));
    expect((api.render.mock.calls[1] as [HTMLElement, WidgetOptions])[1].appearance).toBe(
      'always',
    );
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

  test('a challenge error falls back to the service and reports failure', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();
    const onFailure = vi.fn();

    render(<TurnstileWidget onToken={onToken} onFailure={onFailure} />);
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));

    const [, options] = api.render.mock.calls[0] as [HTMLElement, WidgetOptions];
    act(() => options['error-callback']?.());

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  test('an expired challenge reports failure so the form stops waiting for a token', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();
    const onFailure = vi.fn();

    render(<TurnstileWidget onToken={onToken} onFailure={onFailure} />);
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));

    const [, options] = api.render.mock.calls[0] as [HTMLElement, WidgetOptions];
    act(() => options['expired-callback']?.());

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  test('a challenge timeout reports failure', async () => {
    const api = fakeTurnstile();
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();
    const onFailure = vi.fn();

    render(<TurnstileWidget onToken={onToken} onFailure={onFailure} />);
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));

    const [, options] = api.render.mock.calls[0] as [HTMLElement, WidgetOptions];
    act(() => options['timeout-callback']?.());

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  test('a render that returns no widget id counts as a failure', async () => {
    const api = fakeTurnstile();
    api.render.mockReturnValue(undefined);
    window.turnstile = api as unknown as TurnstileApi;
    const onToken = vi.fn();
    const onFailure = vi.fn();
    const onReady = vi.fn();

    render(
      <TurnstileWidget onToken={onToken} onFailure={onFailure} onReady={onReady} />,
    );

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  test('a script that never settles gives up after the load timeout', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onToken = vi.fn();
    const onFailure = vi.fn();

    render(<TurnstileWidget onToken={onToken} onFailure={onFailure} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TURNSTILE_LOAD_TIMEOUT_MS);
    });

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  test('a failed load removes the script so a later mount retries and succeeds', async () => {
    const onToken = vi.fn();
    const first = render(<TurnstileWidget onToken={onToken} />);

    act(() => {
      turnstileScript().dispatchEvent(new Event('error'));
    });

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(
      document.querySelector('script[src^="https://challenges.cloudflare.com/turnstile"]'),
    ).toBeNull();

    first.unmount();

    // A later mount starts from a clean script, and the token arrives when it loads.
    const api = fakeTurnstile('retry-token');
    const onRetryToken = vi.fn();
    render(<TurnstileWidget onToken={onRetryToken} />);
    const retryScript = turnstileScript();
    window.turnstile = api as unknown as TurnstileApi;
    act(() => {
      retryScript.dispatchEvent(new Event('load'));
    });

    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
    expect(onRetryToken).toHaveBeenCalledWith('retry-token');
  });

  test('a production build with no site key shows the failed state and logs once', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const onToken = vi.fn();
    render(<TurnstileWidget onToken={onToken} />);

    expect(await screen.findByText(TURNSTILE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    expect(onToken).toHaveBeenCalledWith(null);

    render(<TurnstileWidget onToken={vi.fn()} />);
    expect(errorSpy).toHaveBeenCalledTimes(1);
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
