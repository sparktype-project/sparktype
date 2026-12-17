import type { SiteBundle } from '@/core/types';
import { generateHeadersFile } from '../headers.builder';

describe('generateHeadersFile', () => {
  test('lets any origin read the published source files', () => {
    const bundle: SiteBundle = {};

    generateHeadersFile(bundle);

    expect(bundle['_headers']).toBe('/_site/*\n  Access-Control-Allow-Origin: *\n');
  });

  test('adds only the _headers file', () => {
    const bundle: SiteBundle = { 'index.html': '<html></html>' };

    generateHeadersFile(bundle);

    expect(Object.keys(bundle).sort()).toEqual(['_headers', 'index.html']);
  });
});
