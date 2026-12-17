import { describe, expect, it } from 'vitest';
import { buildPagePublishToast, buildSiteOnlineToast } from '../publishToast';

const base = {
  title: 'About us',
  scheduledFor: null,
  site: 'online' as const,
  onlineFailed: false,
  pageUrl: 'https://example.sparktype.site/about-us',
};

describe('buildPagePublishToast', () => {
  it('a local site has only the message', () => {
    expect(buildPagePublishToast({ ...base, site: 'local', pageUrl: null })).toEqual({
      message: 'About us is published',
    });
  });

  it('an online site offers View page', () => {
    expect(buildPagePublishToast(base)).toEqual({
      message: 'About us is published',
      action: {
        label: 'View page',
        kind: 'view-page',
        url: 'https://example.sparktype.site/about-us',
      },
    });
  });

  it('an online site with no address has no action', () => {
    expect(buildPagePublishToast({ ...base, pageUrl: null })).toEqual({
      message: 'About us is published',
    });
  });

  it('an offline site explains why the page is not visible and offers Go live', () => {
    expect(buildPagePublishToast({ ...base, site: 'offline' })).toEqual({
      message: 'About us is published',
      description: "Your site is unpublished, so visitors can't see it yet.",
      action: { label: 'Go live', kind: 'take-site-online' },
    });
  });

  it('a scheduled page says when it will be published and has no action', () => {
    expect(
      buildPagePublishToast({
        ...base,
        scheduledFor: '10 Jun 2026, 09:00',
        site: 'offline',
      }),
    ).toEqual({ message: 'About us is scheduled for 10 Jun 2026, 09:00' });
  });

  it('a failed site online wins over every other variant', () => {
    expect(
      buildPagePublishToast({
        ...base,
        scheduledFor: '10 Jun 2026, 09:00',
        site: 'offline',
        onlineFailed: true,
      }),
    ).toEqual({
      message: "About us is published. We couldn't make your site live.",
      action: { label: 'Go live', kind: 'take-site-online' },
    });
  });
});

describe('buildSiteOnlineToast', () => {
  it('offers View site when there is an address', () => {
    expect(buildSiteOnlineToast('https://example.sparktype.site')).toEqual({
      message: 'Your site is live',
      action: {
        label: 'View site',
        kind: 'view-site',
        url: 'https://example.sparktype.site',
      },
    });
  });

  it('has no action without an address', () => {
    expect(buildSiteOnlineToast(null)).toEqual({ message: 'Your site is live' });
  });
});
