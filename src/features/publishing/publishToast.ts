/**
 * The toast shown after the page flow publishes, as data.
 *
 * The variants depend on the site (local, cloud online, cloud offline), whether the flow took the
 * site online in this action, and whether a schedule was set. Building the model here keeps the
 * wording testable without rendering a toast.
 */

export type PublishToastActionKind = 'view-page' | 'take-site-online' | 'view-site';

export interface PublishToastAction {
  label: string;
  kind: PublishToastActionKind;
  url?: string;
}

export interface PublishToastModel {
  message: string;
  description?: string;
  action?: PublishToastAction;
  /** Present when the toast reports a failure rather than a success. */
  tone?: 'error';
}

export type PublishSiteState = 'local' | 'online' | 'offline';

export interface PagePublishToastInput {
  title: string;
  /** The formatted schedule; set when the page was scheduled instead of published now. */
  scheduledFor: string | null;
  /** The site's state after this publish (online includes a site just taken online). */
  site: PublishSiteState;
  /** `setSiteOnline` failed after the page itself was saved. */
  onlineFailed: boolean;
  /** The sync after saving failed; the page is on this device but not on the site. */
  syncFailure?: string | null;
  /** The page's public address, when the site has one. */
  pageUrl: string | null;
}

const VIEW_PAGE = 'View page';
const TAKE_SITE_ONLINE = 'Go live';

/** A page that was saved but whose site could not be taken online still offers the retry. */
function failedOnlineToast(title: string): PublishToastModel {
  return {
    message: `${title} is published. We couldn't make your site live.`,
    action: { label: TAKE_SITE_ONLINE, kind: 'take-site-online' },
  };
}

export function buildPagePublishToast(input: PagePublishToastInput): PublishToastModel {
  if (input.syncFailure) {
    return {
      message: `${input.title} is saved, but it hasn't reached the site.`,
      description: input.syncFailure,
      tone: 'error',
    };
  }

  if (input.onlineFailed) return failedOnlineToast(input.title);

  if (input.scheduledFor) {
    return { message: `${input.title} is scheduled for ${input.scheduledFor}` };
  }

  if (input.site === 'local') {
    return { message: `${input.title} is published` };
  }

  if (input.site === 'offline') {
    return {
      message: `${input.title} is published`,
      description: "Your site is unpublished, so visitors can't see it yet.",
      action: { label: TAKE_SITE_ONLINE, kind: 'take-site-online' },
    };
  }

  return {
    message: `${input.title} is published`,
    ...(input.pageUrl
      ? { action: { label: VIEW_PAGE, kind: 'view-page' as const, url: input.pageUrl } }
      : {}),
  };
}

/** The toast after taking a whole site online. */
export function buildSiteOnlineToast(siteUrl: string | null): PublishToastModel {
  return {
    message: 'Your site is live',
    ...(siteUrl ? { action: { label: 'View site', kind: 'view-site' as const, url: siteUrl } } : {}),
  };
}
