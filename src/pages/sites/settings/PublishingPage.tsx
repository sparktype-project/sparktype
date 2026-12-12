import { useCallback, useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import UnsavedChangesBar from '@/features/settings/UnsavedChangesBar';
import { Label } from '@/core/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select';
// Card components imported but may be used conditionally
import { Separator } from '@/core/components/ui/separator';
// Switch component not currently used
import { toast } from 'sonner';
import { Download, Globe, Github } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { MoveToCloudDialog } from '@/features/sites/MoveToCloudDialog';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import CloudPublishing from './publishing/CloudPublishing';
import DeployHistory from './publishing/DeployHistory';
import { GitHubFields, NetlifyFields } from './publishing/ProviderFields';
import {
  DEFAULT_PROXY_URL,
  buildPublishingConfig,
  buildPublishingSecrets,
  defaultGitHubConfig,
  defaultNetlifyConfig,
  type GitHubConfigUI,
  type NetlifyConfigUI,
  type PublishingProvider,
} from './publishing/providerConfig';

function LocalPublishing() {
  const { siteId } = useParams<{ siteId: string }>();
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  // Focused selectors: this page previously destructured the bare store, which subscribed it
  // to every store update. `site` is the only reactive read; the rest are stable actions.
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId ?? ''), [siteId]));
  const updateManifest = useAppStore((state: AppStore) => state.updateManifest);
  const updateSiteSecrets = useAppStore((state: AppStore) => state.updateSiteSecrets);
  const loadSite = useAppStore((state: AppStore) => state.loadSite);
  const [hasChanges, setHasChanges] = useState(false);

  // Publishing configuration state
  const [provider, setProviderState] = useState<PublishingProvider>('zip');
  const [netlifyConfig, setNetlifyConfigState] = useState<NetlifyConfigUI>(defaultNetlifyConfig);
  const [githubConfig, setGithubConfigState] = useState<GitHubConfigUI>(defaultGitHubConfig);

  // What the person edits goes through these, so the page knows there is something to save.
  const setProvider = (value: PublishingProvider) => { setProviderState(value); setHasChanges(true); };
  const setNetlifyConfig = (value: NetlifyConfigUI) => { setNetlifyConfigState(value); setHasChanges(true); };
  const setGithubConfig = (value: GitHubConfigUI) => { setGithubConfigState(value); setHasChanges(true); };

  // Load site data including secrets when component mounts
  useEffect(() => {
    if (siteId && !site?.secrets) {
      console.log('[PublishingSettings] Loading site data including secrets');
      loadSite(siteId);
    }
  }, [siteId, site?.secrets, loadSite]);

  // Puts the form back to what is stored: on opening, when the stored site changes, and for Discard.
  const applySite = useCallback(() => {
    setNetlifyConfigState(defaultNetlifyConfig());
    setGithubConfigState(defaultGitHubConfig());
    setHasChanges(false);

    if (site?.manifest.publishingConfig) {
      const config = site.manifest.publishingConfig;
      setProviderState(config.provider);

      // Load Netlify configuration
      const netlifyApiToken = site.secrets?.publishing?.netlify?.apiToken || '';
      const netlifyProxySettings = site.secrets?.publishing?.netlify?.proxySettings;

      if (config.netlify) {
        setNetlifyConfigState({
          siteId: config.netlify?.siteId || '',
          siteName: config.netlify?.siteName || '',
          apiToken: netlifyApiToken,
          customProxyUrl: netlifyProxySettings?.customProxyUrl || DEFAULT_PROXY_URL
        });
      } else if (netlifyApiToken || netlifyProxySettings) {
        setNetlifyConfigState(prev => ({
          ...prev,
          apiToken: netlifyApiToken,
          customProxyUrl: netlifyProxySettings?.customProxyUrl || prev.customProxyUrl
        }));
      }

      // Load GitHub configuration
      const githubAccessToken = site.secrets?.publishing?.github?.accessToken || '';
      if (config.github) {
        setGithubConfigState({
          owner: config.github.owner || '',
          repo: config.github.repo || '',
          branch: config.github.branch || 'main',
          accessToken: githubAccessToken
        });
      } else if (githubAccessToken) {
        setGithubConfigState(prev => ({
          ...prev,
          accessToken: githubAccessToken
        }));
      }
    }
    // If no publishing config but we have secrets, load the tokens
    else {
      const netlifySecrets = site?.secrets?.publishing?.netlify;
      if (netlifySecrets?.apiToken || netlifySecrets?.proxySettings) {
        setNetlifyConfigState(prev => ({
          ...prev,
          apiToken: netlifySecrets?.apiToken || '',
          customProxyUrl: netlifySecrets?.proxySettings?.customProxyUrl || prev.customProxyUrl
        }));
      }
      if (site?.secrets?.publishing?.github?.accessToken) {
        setGithubConfigState(prev => ({
          ...prev,
          accessToken: site.secrets?.publishing?.github?.accessToken || ''
        }));
      }
    }
  }, [site]);

  useEffect(() => {
    applySite();
  }, [applySite]);

  // Rejects when the save fails: the save bar says so, and keeps the edits.
  const handleSaveSettings = async () => {
    if (!site || !siteId) throw new Error('Site data not available.');

    // Save public config to manifest
    await updateManifest(siteId, {
      ...site.manifest,
      publishingConfig: buildPublishingConfig(provider, netlifyConfig, githubConfig),
    });

    // Save secrets separately based on provider
    const secrets = buildPublishingSecrets(site, provider, netlifyConfig, githubConfig);
    if (secrets) await updateSiteSecrets(siteId, secrets);

    setHasChanges(false);
    toast.success('Publishing settings saved.');
  };


  if (!site) {
    return <div>Site not found</div>;
  }

  const pageTitle = `Publishing - ${site?.manifest?.title || 'Loading...'}`;

  return (
    <>
      <title>{pageTitle}</title>

      <div className="space-y-6 max-w-2xl p-6">
        <div>
          <h1 className="text-2xl font-bold">Publishing</h1>
          <p className="text-muted-foreground">
            Configure how you want to publish your site
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="provider-select">Publishing provider</Label>
            <Select value={provider} onValueChange={(value: PublishingProvider) => setProvider(value)}>
              <SelectTrigger id="provider-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zip">
                  <div className="flex items-center gap-2">
                    <Download className="h-4 w-4" />
                    Export as ZIP
                  </div>
                </SelectItem>
                <SelectItem value="netlify">
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4" />
                    Deploy to Netlify
                  </div>
                </SelectItem>
                <SelectItem value="github">
                  <div className="flex items-center gap-2">
                    <Github className="h-4 w-4" />
                    Deploy to GitHub
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>

          </div>

          {provider === 'netlify' && (
            <>
              <NetlifyFields config={netlifyConfig} onChange={setNetlifyConfig} />
            </>
          )}

          {provider === 'github' && (
            <>
              <GitHubFields config={githubConfig} onChange={setGithubConfig} />
            </>
          )}

        </div>

        <Separator />
        <DeployHistory site={site} />

        <Separator />
        <section className="space-y-2" aria-label="Sparktype Cloud">
          <h2 className="text-lg font-semibold">Sparktype Cloud</h2>
          <p className="text-sm text-muted-foreground">
            Host this site for you and keep it in sync across your devices.
          </p>
          <Button variant="outline" onClick={() => setIsMoveOpen(true)}>Move to Sparktype Cloud</Button>
        </section>
      </div>
      <MoveToCloudDialog
        open={isMoveOpen}
        onOpenChange={setIsMoveOpen}
        site={{ id: site.siteId, name: site.manifest.title || 'Untitled site' }}
      />
      <UnsavedChangesBar dirty={hasChanges} onSave={handleSaveSettings} onDiscard={applySite} />
    </>
  );
}

export default function PublishingSettingsPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const online = useSiteOnlineState(siteId);

  // A site on Sparktype Cloud is published by the service, so it has no providers form.
  if (online.kind === 'cloud') {
    return (
      <>
        <title>{`Publishing - ${site?.manifest?.title || 'Loading...'}`}</title>
        <div className="max-w-2xl space-y-6 p-6">
          <div>
            <h1 className="text-2xl font-bold">Publishing</h1>
            <p className="text-muted-foreground">This site is on Sparktype Cloud.</p>
          </div>
          <CloudPublishing
            siteId={siteId}
            siteName={site?.manifest?.title || 'Untitled site'}
            address={online.siteUrl}
          />
        </div>
      </>
    );
  }

  return <LocalPublishing />;
}
