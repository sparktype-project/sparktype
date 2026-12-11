/**
 * Create a site that lives only in this browser.
 *
 * This is the local-site path of the create dialog, extracted so the home page and any other
 * entry point can share it. It uses the same default theme the old `CreateSiteModal` preselects,
 * with no description and no edit protection.
 */
import { CORE_THEMES, GENERATOR_VERSION } from '@/config/editorConfig';
import { generateSiteId } from '@/core/libraries/utils';
import { getMergedThemeDataForForm } from '@/core/services/config/theme.service';
import { useAppStore } from '@/core/state/useAppStore';
import type { LocalSiteData, Manifest } from '@/core/types';

export interface CreateLocalSiteInput {
  title: string;
}

export interface CreateLocalSiteResult {
  siteId: string;
}

export async function createLocalSite({
  title,
}: CreateLocalSiteInput): Promise<CreateLocalSiteResult> {
  const theme = CORE_THEMES[0];
  if (!theme) throw new Error('No theme is available to create a site with.');

  const siteId = generateSiteId(title);
  const { initialConfig } = await getMergedThemeDataForForm(theme.path, {});

  const manifest: Manifest = {
    siteId,
    generatorVersion: GENERATOR_VERSION,
    title: title.trim(),
    description: '',
    theme: {
      name: theme.path,
      config: initialConfig,
    },
    structure: [],
  };

  const newSiteData: LocalSiteData = {
    siteId,
    manifest,
    contentFiles: [],
    themeFiles: [],
    layoutFiles: [],
  };

  await useAppStore.getState().addSite(newSiteData);

  return { siteId };
}
