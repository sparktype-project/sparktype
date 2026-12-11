import { isHttpUrl, isSafeNavigationUrl } from '../safeUrl';

describe('isSafeNavigationUrl', () => {
  const allowed: Array<[string, string]> = [
    ['an https address', 'https://checkout.stripe.test/session'],
    ['an https address with a path', 'https://harbour-cafe.sparktype.site/checkout/return'],
    ['an https address with a port', 'https://localhost:8443/portal'],
    ['http to localhost', 'http://localhost:3000'],
    ['http to localhost with a path', 'http://localhost:8787/v1/billing/portal'],
    ['http to 127.0.0.1', 'http://127.0.0.1:4000/checkout'],
    ['an address with surrounding whitespace', '  https://example.test/path  '],
  ];

  test.each(allowed)('%s is safe', (_name, url) => {
    expect(isSafeNavigationUrl(url)).toBe(true);
  });

  const rejected: Array<[string, string]> = [
    ['a javascript URL', 'javascript:alert(1)'],
    ['a javascript URL with a scheme-like body', 'javascript://example.test/%0aalert(1)'],
    ['a data URL', 'data:text/html,<script>alert(1)</script>'],
    ['a file URL', 'file:///etc/passwd'],
    ['an ftp URL', 'ftp://example.test/blob'],
    ['a mailto URL', 'mailto:person@example.test'],
    ['a protocol-relative URL', '//evil.test/path'],
    ['a root-relative path', '/checkout'],
    ['a relative path', 'checkout/thank-you'],
    ['a bare host', 'example.test'],
    ['plain http to the internet', 'http://evil.test/portal'],
    ['plain http to a lookalike localhost', 'http://localhost.evil.test/'],
    ['plain http to 127.0.0.1 with a trailing attacker suffix', 'http://127.0.0.1.evil.test/'],
    ['a malformed URL', 'https://'],
    ['an empty string', ''],
    ['whitespace only', '   '],
  ];

  test.each(rejected)('%s is rejected', (_name, url) => {
    expect(isSafeNavigationUrl(url)).toBe(false);
  });
});

describe('isHttpUrl', () => {
  test('accepts absolute http and https addresses with a host', () => {
    expect(isHttpUrl('https://harbourcafe.com')).toBe(true);
    expect(isHttpUrl('https://harbour-cafe.sparktype.site/')).toBe(true);
    expect(isHttpUrl('http://localhost:3000')).toBe(true);
    expect(isHttpUrl('http://192.168.0.10:8080')).toBe(true);
  });

  test('rejects anything that is not an absolute web address', () => {
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('data:text/html,hi')).toBe(false);
    expect(isHttpUrl('//host/path')).toBe(false);
    expect(isHttpUrl('/path')).toBe(false);
    expect(isHttpUrl('host.example')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });
});
