// src/core/services/siteSecrets.service.ts
import { readMetadata, removeMetadata, withSiteOperation, writeMetadata } from '@/core/services/storage/siteStorage.service';


/**
 * Defines the shape of the sensitive, non-public data for a site.
 * This data is stored separately and is not included in public site exports.
 */
export interface SiteSecrets {
  cloudinary?: {
    uploadPreset?: string;
    videoUploadPreset?: string;
  };
  imageProviders?: Record<string, Record<string, string | undefined>>;
  publishing?: {
    netlify?: {
      apiToken?: string;
    };
    github?: {
      accessToken?: string;
    };
  };
}

/**
 * Loads the secrets object for a specific site from the database.
 * @param siteId The ID of the site.
 * @returns A promise that resolves to the SiteSecrets object, or an empty object.
 */
export async function loadSiteSecretsFromDb(siteId: string): Promise<SiteSecrets> {
  return (await readMetadata<SiteSecrets>('siteSecrets', siteId)) || {};
}

/**
 * Saves the complete secrets object for a specific site to the database.
 * @param siteId The ID of the site.
 * @param secrets The SiteSecrets object to save.
 */
export async function saveSiteSecretsToDb(siteId: string, secrets: SiteSecrets): Promise<void> {
  await withSiteOperation(siteId, 'secrets-save', async () => {
    await writeMetadata('siteSecrets', siteId, secrets);
  });
}

/**
 * Deletes all secrets for a specific site from the database.
 * This should be called when deleting a site to ensure sensitive data is properly purged.
 * @param siteId The ID of the site whose secrets should be deleted.
 */
export async function deleteSiteSecretsFromDb(siteId: string): Promise<void> {
  await removeMetadata('siteSecrets', siteId);
}

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Combines the secrets saved on this device with those from an imported backup.
 * Each publishing provider takes the backup's entry only when it holds a token;
 * otherwise the device keeps its own. Legacy `proxySettings` are dropped. Other
 * imported secrets replace the device's.
 */
export function mergeImportedSecrets(device: SiteSecrets, imported: SiteSecrets | undefined): SiteSecrets {
  const { publishing: importedPublishing, ...importedOther } = imported ?? {};
  const { publishing: devicePublishing, ...deviceOther } = device;
  const merged: SiteSecrets = { ...deviceOther, ...importedOther };

  // Only the token field is taken from the backup: the rest of an entry is legacy.
  const netlifyToken = importedPublishing?.netlify?.apiToken;
  const githubToken = importedPublishing?.github?.accessToken;
  const netlify = nonEmpty(netlifyToken) ? { apiToken: netlifyToken } : devicePublishing?.netlify;
  const github = nonEmpty(githubToken) ? { accessToken: githubToken } : devicePublishing?.github;

  if (netlify || github) {
    merged.publishing = { ...(netlify && { netlify }), ...(github && { github }) };
  }
  return merged;
}
