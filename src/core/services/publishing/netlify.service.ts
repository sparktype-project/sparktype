import { BaseProvider } from './basePublishing.service';
import type { DeployOptions, PublishingResult, ValidationResult, PublishingConfigSchema } from './types';
import { createStepReporter } from './progress';
import type { LocalSiteData } from '@/core/types';
import { NetlifyApiClient } from './netlify/netlifyApiClient';
import { checkPaths, deployFiles } from './netlify/netlifyDeployment';

export interface NetlifyConfig {
  apiToken: string;
  siteId?: string;
  siteName?: string;
  proxyUrl?: string; // Unused; removed with the proxy settings
}

/**
 * Publishes to Netlify straight from the browser with a file digest deploy: Netlify is told
 * every file's SHA-1 and asks only for the ones it doesn't already have. See
 * `netlify/netlifyDeployment.ts`.
 */
export class NetlifyProvider extends BaseProvider {
  readonly name = 'netlify';
  readonly displayName = 'Netlify';

  async deploy(site: LocalSiteData, config: Record<string, unknown>, options: DeployOptions = {}): Promise<PublishingResult> {
    // A step completes only when its work succeeded; the caller marks the running step failed.
    const progress = createStepReporter(options.onProgress);
    try {
      const fields = this.validateRequiredFields(config, ['apiToken']);
      if (!fields.valid) {
        return { success: false, message: `Configuration error: ${fields.errors.join(', ')}` };
      }
      const netlifyConfig = config as unknown as NetlifyConfig;

      progress.start('build');
      const files = await this.generateSiteFiles(site);
      // Before any request, so a bad file name never creates a Netlify site.
      checkPaths(files.keys());
      progress.complete('build');

      progress.start('upload');
      const client = new NetlifyApiClient(netlifyConfig.apiToken);
      const siteId = netlifyConfig.siteId || (await this.createAndSaveSite(client, site, netlifyConfig));

      const { deployId, url } = await deployFiles(client, siteId, files, () => {
        progress.complete('upload');
        progress.start('finalise');
      });
      progress.complete('finalise');

      return {
        success: true,
        message: 'Site deployed successfully!',
        url,
        details: { deployId, siteId, filesUploaded: files.size },
      };
    } catch (error) {
      console.error('[NetlifyProvider] Deployment failed:', error);
      return { success: false, message: (error as Error).message };
    }
  }

  /**
   * Creates a Netlify site and saves its ID before anything is uploaded, so a publish that
   * fails later reuses this site next time instead of creating another.
   */
  private async createAndSaveSite(client: NetlifyApiClient, site: LocalSiteData, config: NetlifyConfig): Promise<string> {
    const created = await client.createSite(config.siteName || site.manifest.title);

    const { useAppStore } = await import('@/core/state/useAppStore');
    const { updateManifest } = useAppStore.getState();
    await updateManifest(site.siteId, {
      ...site.manifest,
      publishingConfig: {
        provider: site.manifest.publishingConfig?.provider || ('netlify' as const),
        ...site.manifest.publishingConfig,
        netlify: {
          ...site.manifest.publishingConfig?.netlify,
          siteId: created.id,
          siteName: created.name || config.siteName || site.manifest.title,
        },
      },
    });

    return created.id;
  }

  // `siteId` is unused since the proxy went; the parameter goes with the proxy settings UI.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async validateConfig(config: Record<string, unknown>, _siteId?: string): Promise<ValidationResult> {
    const fields = this.validateRequiredFields(config, ['apiToken']);
    if (!fields.valid) return fields;

    try {
      await new NetlifyApiClient(config.apiToken as string).verifyToken();
      return { valid: true, errors: [] };
    } catch (error) {
      return { valid: false, errors: [(error as Error).message] };
    }
  }

  getConfigSchema(): PublishingConfigSchema {
    return {
      type: 'object',
      properties: {
        apiToken: {
          type: 'string',
          title: 'API Token',
          description: 'Your Netlify personal access token'
        },
        siteId: {
          type: 'string',
          title: 'Site ID (Optional)',
          description: 'Existing Netlify site ID to update'
        },
        siteName: {
          type: 'string',
          title: 'Site Name (Optional)',
          description: 'Name for new site (if not updating existing)'
        },
        proxyUrl: {
          type: 'string',
          title: 'Proxy URL (Optional)',
          description: 'Custom proxy function URL (uses default if not provided)'
        }
      },
      required: ['apiToken']
    };
  }
}
