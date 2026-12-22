/**
 * The full-screen flow that takes a cloud site online.
 *
 * Step 1 asks only what needs a decision: a draft or missing homepage, pages without a
 * description, and the remaining notes. Step 2 is the review. The step 1 decisions are applied
 * when the person presses "Go live", one save at a time, and only then is the site
 * taken online. Local and already-Online sites are sent back to Pages.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import type { LocalSiteData } from '@/core/types';
import { listPages } from '@/core/services/builder/pageList';
import { runPrePublishChecks } from '@/core/services/publishing/checks/runPrePublishChecks';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { reportTermsRefusal } from '@/core/services/sync/termsGate';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { usePublicConfig } from '@/core/services/sync/usePublicConfig';
import { getServiceClient } from '@/features/sync/engineInstance';
import { CloudComingSoon } from '@/features/sync/CloudComingSoon';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useFixBilling } from '@/features/sites/BillingBanner';
import { getPageListRows } from '@/features/pages/pageList';
import FlowShell from './FlowShell';
import { mapSiteFindings, type SiteFindingFields } from './findings';
import {
  addressWithoutProtocol,
  countPages,
  draftCountLine,
  publishedCountLine,
} from './counts';
import { buildSiteOnlineToast } from './publishToast';
import { mapSiteOnlineError, type SiteOnlineError } from './siteOnlineError';
import { CHOOSE_HOMEPAGE, SITE_ONLINE_VERIFY_REQUIRED } from './messages';
import { useRemoteSite } from './useRemoteSite';
import { requestThumbnail } from '@/core/services/thumbnails/thumbnailQueue';

const FLOW_NAME = 'Go live';

function openInNewTab(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

function LoadingFlow({ title, onClose, children }: { title: string; onClose: () => void; children: string }) {
  return (
    <FlowShell name={FLOW_NAME} title={title} onClose={onClose}>
      <p className="mt-8 text-sm text-muted-foreground">{children}</p>
    </FlowShell>
  );
}

function SuspendedScreen({ onClose }: { onClose: () => void }) {
  const fixBilling = useFixBilling();

  return (
    <FlowShell name={FLOW_NAME} title="Your site is suspended" onClose={onClose}>
      <div className="mt-8 space-y-6">
        <p className="text-sm text-muted-foreground">
          Fix your billing to go live.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => void fixBilling()}>
            Fix billing
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Back to pages
          </Button>
        </div>
      </div>
    </FlowShell>
  );
}

interface SiteFlowBodyProps {
  siteId: string;
  site: LocalSiteData;
  siteUrl: string | null;
  remoteSiteId: string | null;
  onClose: () => void;
}

function SiteFlowBody({ siteId, site, siteUrl, remoteSiteId, onClose }: SiteFlowBodyProps) {
  const navigate = useNavigate();
  const fixBilling = useFixBilling();
  const pagesPath = `/sites/${siteId}/pages`;

  const [findings, setFindings] = useState<PrePublishFinding[] | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [homepageChoiceState, setHomepageChoiceState] = useState<'publish' | 'choose' | null>(null);
  const [homepagePath, setHomepagePath] = useState('');
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<SiteOnlineError | null>(null);
  const [pending, setPending] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const accountEmail = useAccountStore((state) => state.email);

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

  const fields: SiteFindingFields = useMemo(
    () => mapSiteFindings(findings ?? [], site.contentFiles ?? []),
    [findings, site.contentFiles],
  );

  const homepage = fields.homepage;
  const homepageChoice =
    homepageChoiceState ?? (homepage?.kind === 'missing' ? 'choose' : 'publish');

  const publishedPages = getPageListRows(site, Date.now()).filter((row) => row.status === 'published');

  const homepageToPublish =
    homepage && homepage.kind !== 'missing' && homepageChoice === 'publish' ? homepage.path : null;
  const counts = countPages(
    listPages(site).map((entry) => entry.file),
    homepageToPublish,
  );
  const draftLine = draftCountLine(counts.drafts);
  const addressLabel = addressWithoutProtocol(siteUrl);

  const moreNotes = Math.max(0, fields.notes.length - 3);

  const continueToReview = () => {
    if ((homepage?.kind === 'missing' || homepageChoice === 'choose') && !homepagePath) {
      setError(CHOOSE_HOMEPAGE);
      return;
    }
    setError(null);
    setStep(2);
  };

  const goOnline = async () => {
    if (pending) return;

    if ((homepage?.kind === 'missing' || homepageChoice === 'choose') && !homepagePath) {
      setError(CHOOSE_HOMEPAGE);
      setOnlineError(null);
      setStep(1);
      return;
    }

    setError(null);
    setOnlineError(null);
    setPending(true);

    try {
      // Apply the step 1 decisions, one save each, before asking the site to go online.
      if (homepageChoice === 'publish' && homepage && homepage.kind !== 'missing') {
        const file = site.contentFiles?.find((entry) => entry.path === homepage.path);
        if (file) {
          await useAppStore.getState().updateContentFileOnly(siteId, {
            ...file,
            frontmatter: { ...file.frontmatter, published: true, publishAt: undefined },
          });
        }
      }

      if (homepageChoice === 'choose' && homepagePath) {
        await useAppStore.getState().setAsHomepage(siteId, homepagePath);
      }

      for (const [path, value] of Object.entries(descriptions)) {
        const description = value.trim();
        if (!description) continue;
        const file = site.contentFiles?.find((entry) => entry.path === path);
        if (!file) continue;
        await useAppStore.getState().updateContentFileOnly(siteId, {
          ...file,
          frontmatter: { ...file.frontmatter, description },
        });
      }

      if (!remoteSiteId) throw new ServiceError('offline');
      await getServiceClient().setSiteOnline(remoteSiteId, true);
      requestThumbnail(siteId, { force: true });
      void useAccountStore.getState().refreshRemoteSites();

      const model = buildSiteOnlineToast(siteUrl);
      navigate(pagesPath);
      toast.success(model.message, {
        ...(model.action && siteUrl
          ? { action: { label: model.action.label, onClick: () => openInNewTab(siteUrl) } }
          : {}),
      });
    } catch (failure) {
      // Going online is the person's own action: a terms refusal may open the dialog.
      reportTermsRefusal(failure);
      if (failure instanceof ServiceError && failure.code === 'email_not_verified') {
        // Nothing went online, so keep the review and say that plainly beside the verify
        // dialog rather than implying the site is now live.
        setOnlineError({ message: SITE_ONLINE_VERIFY_REQUIRED, fixBilling: false });
        setVerifyOpen(true);
      } else {
        setOnlineError(mapSiteOnlineError(failure));
      }
    } finally {
      setPending(false);
    }
  };

  const primaryClass = 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-300';

  return (
    <>
      <FlowShell
        name={FLOW_NAME}
        title={step === 1 ? 'Check your site' : 'Ready to go live?'}
        onClose={onClose}
        error={error ?? onlineError?.message ?? null}
      >
      {findings === null ? (
        <p className="mt-8 text-sm text-muted-foreground">Checking your site</p>
      ) : step === 1 ? (
        <div className="mt-8 space-y-8">
          {homepage && (
            <section className="space-y-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4" aria-labelledby="homepage-heading">
              <h2 id="homepage-heading" className="text-base font-semibold">
                {homepage.kind === 'missing' ? 'Your site has no homepage' : 'Your homepage is a draft'}
              </h2>

              <div role="radiogroup" aria-label="Homepage choice" className="space-y-2">
                {homepage.kind !== 'missing' && (
                  <label className="flex min-h-6 items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name="homepage-choice"
                      className="mt-1"
                      checked={homepageChoice === 'publish'}
                      onChange={() => {
                        setHomepageChoiceState('publish');
                        setError(null);
                      }}
                    />
                    Publish {homepage.title}
                  </label>
                )}

                <label className="flex min-h-6 items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="homepage-choice"
                    className="mt-1"
                    checked={homepageChoice === 'choose'}
                    onChange={() => {
                      setHomepageChoiceState('choose');
                      setError(null);
                    }}
                  />
                  Choose another page as the homepage
                </label>
              </div>

              {homepageChoice === 'choose' && (
                <div className="space-y-2">
                  <Label htmlFor="homepage-page">Homepage</Label>
                  <select
                    id="homepage-page"
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    value={homepagePath}
                    onChange={(event) => {
                      setHomepagePath(event.target.value);
                      setError(null);
                    }}
                  >
                    <option value="">Choose a page</option>
                    {publishedPages.map((page) => (
                      <option key={page.path} value={page.path}>
                        {page.title}
                      </option>
                    ))}
                  </select>
                  {publishedPages.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      Publish a page first, then come back to go live.
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {fields.descriptionPages.length > 0 && (
            <section className="space-y-3" aria-labelledby="descriptions-heading">
              <div className="space-y-1">
                <h2 id="descriptions-heading" className="text-base font-semibold">
                  Pages without a description
                </h2>
                <p className="text-sm text-muted-foreground">
                  You can skip this. Search results show a guess until you add them.
                </p>
              </div>

              {fields.descriptionPages.slice(0, 5).map((page, index) => {
                const id = `site-description-${index}`;
                const value = descriptions[page.path] ?? '';
                return (
                  <div key={page.path} className="space-y-1">
                    <Label htmlFor={id}>{page.title}</Label>
                    <Input
                      id={id}
                      value={value}
                      placeholder="Add a short description"
                      className={value.trim() === '' ? 'border-amber-400 focus-visible:ring-amber-300' : undefined}
                      onChange={(event) => {
                        const next = event.target.value;
                        setDescriptions((current) => ({ ...current, [page.path]: next }));
                      }}
                    />
                  </div>
                );
              })}

              {fields.descriptionPages.length > 5 && (
                <p className="text-sm text-muted-foreground">
                  and {fields.descriptionPages.length - 5} more
                </p>
              )}
            </section>
          )}

          {fields.notes.length > 0 && (
            <section className="space-y-2" aria-labelledby="notes-heading">
              <h2 id="notes-heading" className="text-base font-semibold">
                Other things to fix
              </h2>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {fields.notes.slice(0, 3).map((finding) => (
                  <li key={finding.id} className="flex gap-2">
                    <span>{finding.message}</span>
                    <Link
                      to={finding.fixHref}
                      className="inline-flex min-h-6 shrink-0 items-center font-medium text-foreground underline"
                      aria-label={`Fix: ${finding.message}`}
                    >
                      Fix
                    </Link>
                  </li>
                ))}
              </ul>
              {moreNotes > 0 && <p className="text-sm text-muted-foreground">{moreNotes} more notes</p>}
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => navigate(pagesPath)}>
              Cancel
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
              <dt className="text-sm text-muted-foreground">Address</dt>
              <dd className="text-right text-sm font-medium">{addressLabel ?? 'No address yet'}</dd>
            </div>
            <div className="space-y-1 px-4 py-3 text-sm">
              <p>{publishedCountLine(counts.published)}</p>
              {draftLine && <p className="text-muted-foreground">{draftLine}</p>}
            </div>
          </dl>

          {onlineError?.fixBilling && (
            <Button type="button" variant="link" className="h-auto min-h-6 p-0" onClick={() => void fixBilling()}>
              Fix billing
            </Button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={() => { setOnlineError(null); setError(null); setStep(1); }}>
              Back to details
            </Button>
            <Button type="button" className={primaryClass} onClick={() => void goOnline()} disabled={pending}>
              {pending ? 'Going live…' : 'Go live'}
            </Button>
          </div>
        </div>
      )}
      </FlowShell>

      <SignInDialog
        open={verifyOpen}
        onOpenChange={setVerifyOpen}
        mode="verify-email"
        initialEmail={accountEmail ?? undefined}
      />
    </>
  );
}

function ComingSoonFlow({ onClose }: { onClose: () => void }) {
  const [isSignInOpen, setIsSignInOpen] = useState(false);

  return (
    <>
      <FlowShell name={FLOW_NAME} title="Sparktype Cloud is coming soon" onClose={onClose}>
        <div className="mt-8">
          <CloudComingSoon showHeading={false} onHaveInvite={() => setIsSignInOpen(true)} />
        </div>
      </FlowShell>
      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} openToSignIn />
    </>
  );
}

export default function PublishSiteFlow() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const navigate = useNavigate();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const online = useSiteOnlineState(siteId);
  const { loading: remoteLoading, remoteSiteId, remote } = useRemoteSite(siteId);
  const [loaded, setLoaded] = useState(false);
  const accountStatus = useAccountStore((state) => state.status);
  const { signUp } = usePublicConfig();
  const inviteSignedOut = signUp === 'invite' && accountStatus !== 'signed-in';

  const pagesPath = `/sites/${siteId}/pages`;
  const close = useCallback(() => navigate(pagesPath), [navigate, pagesPath]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await useAppStore.getState().loadSite(siteId);
      } catch {
        // The redirect below covers a site that is not on this device.
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  if (remoteLoading) {
    return <LoadingFlow title="Check your site" onClose={close}>Loading your site</LoadingFlow>;
  }

  // A site the sites page knows only from the account has a remote id but no local copy; it is
  // still a cloud site, so the stored id prevents a moment of stale online state redirecting it.
  const looksCloud = online.kind === 'cloud' || remoteSiteId !== null;

  if (!looksCloud) {
    return <Navigate to={pagesPath} replace />;
  }

  if (online.role === 'editor') {
    return (
      <FlowShell name={FLOW_NAME} title="Only the site owner can take this site online" onClose={close}>
        <div className="mt-8 space-y-6">
          <p className="text-sm text-muted-foreground">
            You can still edit pages and publish them to the site.
          </p>
          <Button type="button" variant="secondary" onClick={close}>
            Back to pages
          </Button>
        </div>
      </FlowShell>
    );
  }

  if (inviteSignedOut) {
    return <ComingSoonFlow onClose={close} />;
  }

  if (online.suspended) {
    return <SuspendedScreen onClose={close} />;
  }

  if (online.online) {
    return <Navigate to={pagesPath} replace />;
  }

  if (!loaded) {
    return <LoadingFlow title="Check your site" onClose={close}>Loading your site</LoadingFlow>;
  }

  if (!site?.contentFiles) {
    return <Navigate to={pagesPath} replace />;
  }

  return (
    <SiteFlowBody
      siteId={siteId}
      site={site}
      siteUrl={online.siteUrl ?? remote?.url ?? null}
      remoteSiteId={remoteSiteId}
      onClose={close}
    />
  );
}
