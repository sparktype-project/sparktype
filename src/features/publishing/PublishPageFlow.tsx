/**
 * The full-screen flow that publishes one page or collection item.
 *
 * Step 1 shows the fields the author should review every time, step 2 is the final review (when
 * to publish, and whether to take an offline site online too). Nothing is written until
 * "Publish page": closing the flow or using the browser back button is always safe.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Switch } from '@/core/components/ui/switch';
import { Textarea } from '@/core/components/ui/textarea';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import type { Collection } from '@/core/types';
import type { ImageRef, LocalSiteData, MarkdownFrontmatter, ParsedMarkdownFile } from '@/core/types';
import { getCollectionContext } from '@/core/services/collectionContext.service';
import { isInvalidPublishAt, parsePublishAt } from '@/core/services/builder/schedule';
import { listPages } from '@/core/services/builder/pageList';
import { runPrePublishChecks } from '@/core/services/publishing/checks/runPrePublishChecks';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';
import {
  formatScheduledAt,
  fromLocalInputValue,
  toLocalInputValue,
} from '@/core/services/scheduleFormat';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { reportTermsRefusal } from '@/core/services/sync/termsGate';
import { getServiceClient, getSyncEngine } from '@/features/sync/engineInstance';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { useVerifyEmailDialogStore } from '@/features/sync/verifyEmailDialogStore';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useFixBilling } from '@/features/sites/BillingBanner';
import { MultiTagSelector } from '@/features/editor/components/TagSelector';
import { sitePublishPath } from './routes';
import FlowShell from './FlowShell';
import { mapPageFindings, type PageFindingFields } from './findings';
import { buildPagePublishToast, type PublishToastModel } from './publishToast';
import { FIX_BEFORE_PUBLISH, PAGE_PUBLISH_FAILED, SCHEDULE_TIME_REQUIRED, TITLE_REQUIRED } from './messages';
import { useRemoteSite } from './useRemoteSite';
import { requestThumbnail } from '@/core/services/thumbnails/thumbnailQueue';

const FLOW_NAME = 'Publish page';

function isFeatureImage(value: unknown): value is ImageRef {
  return (
    typeof value === 'object' &&
    value !== null &&
    'src' in value &&
    typeof (value as ImageRef).src === 'string' &&
    (value as ImageRef).src !== ''
  );
}

/** The public path of a page, `/` for the homepage and `/about-us` for a page. */
function pageAddress(site: LocalSiteData, file: ParsedMarkdownFile): string {
  const entry = listPages(site).find((page) => page.file.path === file.path);
  const url = entry?.url ?? file.slug;
  return url ? `/${url.replace(/^\/+|\/+$/g, '')}` : '/';
}

function absoluteUrl(siteUrl: string | null, address: string): string | null {
  if (!siteUrl) return null;
  const base = siteUrl.replace(/\/+$/g, '');
  return address === '/' ? `${base}/` : `${base}${address}`;
}

function openInNewTab(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Hands a toast model to sonner, turning its action into the matching click handler. */
function showToast(
  model: PublishToastModel,
  actions: { takeSiteOnline: () => void } | null,
): void {
  let action: { label: string; onClick: () => void } | undefined;
  if (model.action?.kind === 'view-page' && model.action.url) {
    const url = model.action.url;
    action = { label: model.action.label, onClick: () => openInNewTab(url) };
  } else if (model.action?.kind === 'take-site-online' && actions) {
    action = { label: model.action.label, onClick: actions.takeSiteOnline };
  }

  if (model.tone === 'error') {
    toast.error(model.message, {
      ...(model.description ? { description: model.description } : {}),
    });
    return;
  }

  toast.success(model.message, {
    ...(model.description ? { description: model.description } : {}),
    ...(action ? { action } : {}),
  });
}

interface PageFlowBodyProps {
  siteId: string;
  site: LocalSiteData;
  file: ParsedMarkdownFile;
  collection: Collection | undefined;
  onClose: () => void;
}

function PageFlowBody({ siteId, site, file, collection, onClose }: PageFlowBodyProps) {
  const navigate = useNavigate();
  const siteState = useSiteOnlineState(siteId);
  const { remoteSiteId } = useRemoteSite(siteId);
  const fixBilling = useFixBilling();

  const frontmatter = file.frontmatter;
  const featured = isFeatureImage(frontmatter.featured_image) ? frontmatter.featured_image : null;

  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState(typeof frontmatter.title === 'string' ? frontmatter.title : '');
  const [description, setDescription] = useState(
    typeof frontmatter.description === 'string' ? frontmatter.description : '',
  );
  const [tags, setTags] = useState<Record<string, string[]>>(
    frontmatter.tags && typeof frontmatter.tags === 'object' ? frontmatter.tags : {},
  );
  const [imageAlt, setImageAlt] = useState(featured?.alt ?? '');

  const [titleError, setTitleError] = useState<string | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const accountEmail = useAccountStore((state) => state.email);

  // The schedule keeps its stored ISO value until a new time is chosen or "Right now" clears it.
  // A value in the past is due already, so the review reads "Right now" and publishing clears it.
  const storedScheduleIsFuture = useMemo(() => {
    const at = parsePublishAt(frontmatter.publishAt);
    return at !== null && at > Date.now() ? frontmatter.publishAt : undefined;
  }, [frontmatter.publishAt]);
  const [when, setWhen] = useState<'now' | 'scheduled'>(
    storedScheduleIsFuture ? 'scheduled' : 'now',
  );
  const [scheduleInput, setScheduleInput] = useState(toLocalInputValue(storedScheduleIsFuture));
  const [publishAt, setPublishAt] = useState<string | undefined>(storedScheduleIsFuture);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [takeSiteOnlineToo, setTakeSiteOnlineToo] = useState(true);

  const [findings, setFindings] = useState<PrePublishFinding[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    runPrePublishChecks(site)
      .then((result) => {
        if (!cancelled) setFindings(result);
      })
      .catch(() => {
        if (!cancelled) setFindings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [site]);

  const address = useMemo(() => pageAddress(site, file), [site, file]);
  const fields: PageFindingFields = useMemo(
    () => mapPageFindings(findings ?? [], file.path),
    [findings, file.path],
  );

  const invalidSchedule = isInvalidPublishAt(frontmatter.publishAt) || fields.invalidSchedule;
  const descriptionMissing = description.trim() === '';
  const altMissing = featured !== null && imageAlt.trim() === '';

  const reviewAddress = address;
  const previewHref = `/sites/${siteId}/view${address === '/' ? '' : address}`;

  const listPath = collection
    ? `/sites/${siteId}/collections/${collection.id}`
    : `/sites/${siteId}/pages`;

  const isEditor = siteState.role === 'editor';
  // Taking the site online is the owner's choice, and the owner's billing state is not shown.
  const showSiteRow =
    !isEditor && siteState.kind === 'cloud' && !siteState.online && !siteState.suspended;
  const showSuspendedRow = !isEditor && siteState.kind === 'cloud' && siteState.suspended;

  const whenLabel = (() => {
    if (when === 'scheduled') {
      const formatted = formatScheduledAt(publishAt);
      return formatted ? `Scheduled for ${formatted}` : 'Choose a date and time';
    }
    return 'Right now';
  })();

  const changeTitle = (value: string) => {
    setTitle(value);
    setTitleError(null);
    setFlowError(null);
  };

  const chooseRightNow = () => {
    setWhen('now');
    setPublishAt(undefined);
    setScheduleInput('');
    setScheduleError(null);
  };

  const changeScheduleInput = (value: string) => {
    setScheduleInput(value);
    setPublishAt(fromLocalInputValue(value));
    setScheduleError(value && !fromLocalInputValue(value) ? SCHEDULE_TIME_REQUIRED : null);
  };

  const continueToReview = () => {
    if (title.trim() === '') {
      setTitleError(TITLE_REQUIRED);
      return;
    }
    if (fields.blockingNotes.length > 0) {
      setFlowError(FIX_BEFORE_PUBLISH);
      return;
    }
    setTitleError(null);
    setFlowError(null);
    setStep(2);
  };

  const publish = async () => {
    if (publishing) return;

    if (when === 'scheduled' && !publishAt) {
      setScheduleError(SCHEDULE_TIME_REQUIRED);
      setChooserOpen(true);
      return;
    }

    setFlowError(null);

    const nextFrontmatter: MarkdownFrontmatter = {
      ...frontmatter,
      title: title.trim(),
      description: description.trim() || undefined,
      tags: Object.keys(tags).length > 0 ? tags : undefined,
      publishAt: when === 'scheduled' ? publishAt : undefined,
      published: true,
    };
    if (featured) {
      nextFrontmatter.featured_image = { ...featured, alt: imageAlt.trim() || undefined };
    }

    setPublishing(true);
    try {
      await useAppStore.getState().updateContentFileOnly(siteId, {
        ...file,
        frontmatter: nextFrontmatter,
      });
    } catch {
      setFlowError(PAGE_PUBLISH_FAILED);
      setPublishing(false);
      return;
    }

    // The page is saved: its site's thumbnail may have changed whether or not it goes online.
    requestThumbnail(siteId, { force: true });

    let onlineFailed = false;
    let tookOnline = false;
    if (showSiteRow && takeSiteOnlineToo) {
      try {
        if (!remoteSiteId) throw new Error('No remote site id');
        await getServiceClient().setSiteOnline(remoteSiteId, true);
        tookOnline = true;
        void useAccountStore.getState().refreshRemoteSites();
      } catch (failure) {
        // Going online is the person's own action: a terms refusal may open the dialog.
        reportTermsRefusal(failure);
        if (failure instanceof ServiceError && failure.code === 'email_not_verified') {
          // The page itself is already saved as published. Finish the normal completion and
          // ask the person to verify instead of stranding the flow on the review. The dialog
          // lives above the router, so navigating to the list does not close it.
          useVerifyEmailDialogStore
            .getState()
            .requestVerifyEmail(accountEmail ?? undefined);
        }
        onlineFailed = true;
      }
    }

    let syncFailure: string | null = null;
    if (siteState.kind === 'cloud' || remoteSiteId) {
      try {
        await getSyncEngine().syncNow(siteId);
        const entry = useServicesSyncStore.getState().statuses[siteId];
        if (entry && entry.status !== 'synced' && entry.status !== 'syncing') {
          syncFailure = entry.detail?.trim() || 'Sync failed.';
        }
      } catch (failure) {
        syncFailure = failure instanceof ServiceError ? failure.message : 'Sync failed.';
      }
    }

    setPublishing(false);

    const model = buildPagePublishToast({
      title: title.trim(),
      scheduledFor:
        when === 'scheduled' && publishAt ? formatScheduledAt(publishAt) : null,
      site:
        siteState.kind === 'local'
          ? 'local'
          : siteState.online || tookOnline
            ? 'online'
            : 'offline',
      onlineFailed,
      syncFailure,
      pageUrl: absoluteUrl(siteState.siteUrl, reviewAddress),
    });

    navigate(listPath);
    showToast(model, { takeSiteOnline: () => navigate(sitePublishPath(siteId)) });
  };

  const primaryClass = 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-300';

  return (
    <>
      <FlowShell
        name={FLOW_NAME}
        title={step === 1 ? 'Check your page details' : `Ready to publish ${title.trim() || 'this page'}?`}
        onClose={onClose}
        previewHref={previewHref}
        error={flowError}
      >
      {step === 1 ? (
        <div className="mt-8 space-y-6">
          <div className="space-y-2">
            <Label htmlFor="publish-title">Title</Label>
            <Input
              id="publish-title"
              value={title}
              aria-invalid={titleError !== null}
              aria-describedby={titleError ? 'publish-title-error' : undefined}
              onChange={(event) => changeTitle(event.target.value)}
            />
            {titleError && (
              <p id="publish-title-error" role="alert" className="text-xs text-destructive">
                {titleError}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="publish-description">Description</Label>
            <Textarea
              id="publish-description"
              rows={3}
              value={description}
              placeholder="Add a short description"
              aria-describedby={descriptionMissing ? 'publish-description-hint' : undefined}
              className={descriptionMissing ? 'border-amber-400 focus-visible:ring-amber-300' : undefined}
              onChange={(event) => setDescription(event.target.value)}
            />
            {descriptionMissing && (
              <p id="publish-description-hint" className="text-xs text-amber-700">
                Search results show a guess until you add one.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Address</p>
            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="publish-page-address">
              {address}
            </p>
          </div>

          <div className="space-y-2">
            <MultiTagSelector
              siteId={siteId}
              collectionId={collection?.id ?? ''}
              contentTags={tags}
              onTagsChange={(groupId, tagIds) => {
                setTags((current) => {
                  const next = { ...current };
                  if (tagIds.length === 0) delete next[groupId];
                  else next[groupId] = tagIds;
                  return next;
                });
              }}
            />
          </div>

          {featured && (
            <div className="space-y-2">
              <Label htmlFor="publish-image-alt">Image alt text</Label>
              <Input
                id="publish-image-alt"
                value={imageAlt}
                aria-describedby={altMissing ? 'publish-image-alt-hint' : undefined}
                className={altMissing ? 'border-amber-400 focus-visible:ring-amber-300' : undefined}
                onChange={(event) => setImageAlt(event.target.value)}
              />
              {altMissing && (
                <p id="publish-image-alt-hint" className="text-xs text-amber-700">
                  Say what the image shows for people who cannot see it.
                </p>
              )}
            </div>
          )}

          {fields.blockingNotes.length > 0 && (
            <div className="space-y-2" role="alert">
              {fields.blockingNotes.map((finding) => (
                <p key={finding.id} className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {finding.message}{' '}
                  <Link
                    to={finding.fixHref}
                    className="inline-flex min-h-6 items-center font-medium underline"
                    aria-label={`Fix: ${finding.message}`}
                  >
                    Fix
                  </Link>
                </p>
              ))}
            </div>
          )}

          {fields.notes.length > 0 && (
            <ul className="space-y-2 text-sm text-muted-foreground">
              {fields.notes.map((finding) => (
                <li key={finding.id} className="flex gap-2">
                  <span>{finding.message}</span>
                  <Link to={finding.fixHref} className="inline-flex min-h-6 shrink-0 items-center font-medium text-foreground underline">
                    Fix
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Back to editor
            </Button>
            <Button type="button" className={primaryClass} onClick={continueToReview}>
              Continue to review
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          <dl className="divide-y rounded-lg border">
            <div className="flex items-start justify-between gap-4 px-4 py-3">
              <dt className="text-sm text-muted-foreground">Page</dt>
              <dd className="text-right text-sm">
                <span className="block font-medium">{title.trim()}</span>
                <span className="block text-muted-foreground">{reviewAddress}</span>
              </dd>
            </div>

            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-4">
                <dt className="text-sm text-muted-foreground">When</dt>
                <dd className="text-right">
                  <button
                    type="button"
                    className="inline-flex min-h-6 items-center gap-1 text-sm font-medium hover:underline"
                    aria-expanded={chooserOpen}
                    onClick={() => setChooserOpen((open) => !open)}
                  >
                    {whenLabel}
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </dd>
              </div>

              {invalidSchedule && (
                <p role="alert" className="mt-2 text-right text-xs text-destructive">
                  The stored schedule &ldquo;{String(frontmatter.publishAt)}&rdquo; is not a valid
                  date and time. Pick a new time or choose Right now.
                </p>
              )}

              {chooserOpen && (
                <div className="mt-3 space-y-3 rounded-md border bg-muted/20 p-4">
                  <div role="radiogroup" aria-label="Publish time" className="space-y-2">
                    <label className="flex min-h-6 items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="publish-when"
                        checked={when === 'now'}
                        onChange={chooseRightNow}
                      />
                      Right now
                    </label>
                    <label className="flex min-h-6 items-center gap-2 text-sm">
                      <input
                        type="radio"
                        name="publish-when"
                        checked={when === 'scheduled'}
                        onChange={() => setWhen('scheduled')}
                      />
                      Schedule for later
                    </label>
                  </div>

                  {when === 'scheduled' && (
                    <div className="space-y-2">
                      <Label htmlFor="publish-at">Publish at</Label>
                      <Input
                        id="publish-at"
                        type="datetime-local"
                        value={scheduleInput}
                        aria-invalid={scheduleError !== null}
                        aria-describedby={scheduleError ? 'publish-at-error' : undefined}
                        onChange={(event) => changeScheduleInput(event.target.value)}
                      />
                      {scheduleError && (
                        <p id="publish-at-error" role="alert" className="text-xs text-destructive">
                          {scheduleError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </dl>

          {showSiteRow && (
            <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
              <div className="space-y-1">
                <Label htmlFor="take-site-online-too">Make site live too</Label>
                <p className="text-sm text-muted-foreground">
                  Your site is unpublished. Visitors can&apos;t see this page until it&apos;s live.
                </p>
              </div>
              <Switch
                id="take-site-online-too"
                checked={takeSiteOnlineToo}
                onCheckedChange={setTakeSiteOnlineToo}
              />
            </div>
          )}

          {showSuspendedRow && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm">
              <p className="font-medium">Your site is suspended</p>
              <Button type="button" variant="link" className="h-auto min-h-6 p-0" onClick={() => void fixBilling()}>
                Fix billing
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => { setFlowError(null); setStep(1); }}>
              Back to details
            </Button>
            <Button type="button" className={primaryClass} onClick={() => void publish()} disabled={publishing}>
              {publishing ? 'Publishing…' : 'Publish page'}
            </Button>
          </div>
        </div>
      )}
      </FlowShell>
    </>
  );
}

export default function PublishPageFlow() {
  const { siteId = '', '*': splat = '' } = useParams<{ siteId: string; '*': string }>();
  const navigate = useNavigate();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await useAppStore.getState().loadSite(siteId);
      } catch {
        // A site that cannot load falls through to the not-found state below.
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  const slugPath = splat.replace(/^\/+|\/+$/g, '');
  const file = useMemo(() => {
    if (!site?.contentFiles) return undefined;
    if (!slugPath) return site.contentFiles.find((entry) => entry.frontmatter.homepage === true);
    return site.contentFiles.find((entry) => entry.path === `content/${slugPath}.md`);
  }, [site, slugPath]);

  const collection = useMemo(
    () => (site && file ? getCollectionContext(file.path, site, false).collection : undefined),
    [site, file],
  );

  const backToEditor = useCallback(() => {
    if (file) navigate(`/sites/${siteId}/edit/content/${file.slug}`);
    else navigate(`/sites/${siteId}/pages`);
  }, [navigate, siteId, file]);

  const backToPages = useCallback(() => navigate(`/sites/${siteId}/pages`), [navigate, siteId]);

  if (!loaded) {
    return (
      <FlowShell name={FLOW_NAME} title="Check your page details" onClose={backToEditor}>
        <p className="mt-8 text-sm text-muted-foreground">Loading your page</p>
      </FlowShell>
    );
  }

  if (!site || !file) {
    return (
      <FlowShell name={FLOW_NAME} title="We couldn't find that page" onClose={backToPages}>
        <div className="mt-8 space-y-6">
          <p className="text-sm text-muted-foreground">
            It may have been deleted or moved since the editor opened.
          </p>
          <Button type="button" variant="secondary" onClick={backToPages}>
            Back to pages
          </Button>
        </div>
      </FlowShell>
    );
  }

  return (
    <PageFlowBody
      key={file.path}
      siteId={siteId}
      site={site}
      file={file}
      collection={collection}
      onClose={backToEditor}
    />
  );
}
