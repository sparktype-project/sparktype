import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { SECURITY_CONFIG } from '@/config/editorConfig';
import { PREVIEW_BRIDGE_SCRIPT, previewBridgeTag } from '../previewBridge';

const headers = readFileSync(resolve(process.cwd(), 'public/_headers'), 'utf8');
const policy = headers.match(/^ {2}Content-Security-Policy: (.+)$/m)?.[1] ?? '';
const directive = (name: string) =>
  policy.split(';').map((part) => part.trim().split(/\s+/)).find(([key]) => key === name)?.slice(1) ?? [];

describe('preview bridge script', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  test('carries the view root as data and keeps the script text fixed', () => {
    const tag = previewBridgeTag('/sites/a"b/view');
    expect(tag).toContain('data-view-root="/sites/a&quot;b/view"');
    expect(tag).toContain(`>${PREVIEW_BRIDGE_SCRIPT}</script>`);
  });

  test('asks the parent to navigate when an internal link is clicked', () => {
    const post = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {});
    const script = document.createElement('script');
    script.dataset.viewRoot = '/sites/s1/view';
    vi.spyOn(document, 'currentScript', 'get').mockReturnValue(script);
    new Function(PREVIEW_BRIDGE_SCRIPT)();

    document.body.innerHTML = '<a href="/about">About</a>';
    document.querySelector('a')!.click();

    expect(post).toHaveBeenCalledWith({ type: 'SIGNUM_NAVIGATE', path: '/sites/s1/view/about' }, '*');
  });
});

describe('content security policy', () => {
  test('allows the preview script by hash and no other inline script', () => {
    const hash = createHash('sha256').update(PREVIEW_BRIDGE_SCRIPT).digest('base64');
    expect(directive('script-src')).toContain(`'sha256-${hash}'`);
    expect(directive('script-src')).not.toContain("'unsafe-inline'");
    expect(directive('script-src')).not.toContain('https:');
  });

  test('allows every domain a theme may load scripts from', () => {
    for (const domain of SECURITY_CONFIG.TRUSTED_SCRIPT_DOMAINS) {
      expect(directive('script-src')).toContain(`https://${domain}`);
    }
  });

  test('blocks plugins, foreign base URLs and foreign framing', () => {
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'self'"]);
    expect(directive('frame-ancestors')).toEqual(["'self'"]);
  });

  test('keeps the policy line within the Cloudflare header limit', () => {
    expect(`  Content-Security-Policy: ${policy}`.length).toBeLessThanOrEqual(2000);
  });
});
