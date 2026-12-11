import { describe, expect, it } from 'vitest';
import { pagePublishPath, sitePublishPath } from '../routes';

describe('publish routes', () => {
  it('builds the page flow path from a slug path', () => {
    expect(pagePublishPath('s1', 'about-us')).toBe('/sites/s1/publish/page/about-us');
    expect(pagePublishPath('s1', '/about-us/team/')).toBe('/sites/s1/publish/page/about-us/team');
  });

  it('builds the site flow path', () => {
    expect(sitePublishPath('s1')).toBe('/sites/s1/publish/site');
  });
});
