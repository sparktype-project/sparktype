// src/pages/sites/settings/SiteSettingsPage.tsx

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';

// State and Services
import { useAppStore } from '@/core/state/useAppStore';
import { getMergedThemeDataFieldsForForm } from '@/core/services/config/theme.service';
import { HtmlSanitizerService } from '@/core/services/htmlSanitizer.service';

// Types
import { type Manifest, type ImageRef } from '@/core/types';
import { type RJSFSchema } from '@rjsf/utils';

// UI Components
import UnsavedChangesBar from '@/features/settings/UnsavedChangesBar';
import StoragePersistenceStatus from '@/features/site-settings/components/StoragePersistenceStatus';
import SiteSettingsForm from '@/features/site-settings/components/SiteSettingsForm';
import { toast } from 'sonner';

// Define the shape of the form's local state
interface PageFormData {
  title: string;
  description: string;
  author: string;
  baseUrl: string;
  discourageSearchEngines: boolean;
  logo: ImageRef | undefined;
  favicon: ImageRef | undefined;
}

export default function SiteSettingsPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();

  const site = useAppStore(useCallback(state => state.getSiteById(siteId), [siteId]));
  const updateManifestAction = useAppStore(state => state.updateManifest);

  const [formData, setFormData] = useState<PageFormData | null>(null);
  const [themeDataSchema, setThemeDataSchema] = useState<RJSFSchema | null>(null);
  const [themeData, setThemeData] = useState<Record<string, unknown>>({});
  const [themeDataChanged, setThemeDataChanged] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);

  const loadThemeData = useCallback(async () => {
    if (!site?.manifest?.theme?.name) return;
    try {
      const { schema, initialData } = await getMergedThemeDataFieldsForForm(
        site.manifest.theme.name,
        site.manifest.theme.themeData || {},
        undefined,
        siteId
      );
      setThemeDataSchema(schema);
      setThemeData(initialData);
    } catch (error) {
      console.error('Failed to load theme data schema:', error);
    }
  }, [site?.manifest?.theme?.name, site?.manifest?.theme?.themeData, siteId]);

  // Puts the form back to what is stored. Used when the page opens, when the stored site changes
  // and by Discard.
  const resetFromSite = useCallback(() => {
    if (!site?.manifest) return;
    setFormData({
      title: site.manifest.title,
      description: site.manifest.description,
      author: site.manifest.author || '',
      baseUrl: site.manifest.baseUrl || '',
      discourageSearchEngines: site.manifest.discourageSearchEngines === true,
      logo: site.manifest.logo,
      favicon: site.manifest.favicon,
    });
    setHasChanges(false);
    setThemeDataChanged(false);
    void loadThemeData();
  }, [site, loadThemeData]);

  useEffect(() => {
    if (site?.manifest) {
      setIsLoading(true);
      resetFromSite();
      setIsLoading(false);
    }
  }, [site, resetFromSite]);

  const handleThemeDataChange = useCallback((newData: Record<string, unknown>) => {
    const sanitizedData = HtmlSanitizerService.sanitizeThemeData(newData);
    setThemeData(sanitizedData);
    setThemeDataChanged(true);
    setHasChanges(true);
  }, []);

  const handleFormChange = useCallback((newData: PageFormData) => {
    setFormData(newData);
    setHasChanges(true);
  }, []);

  // Rejects when the save fails: the save bar says so, and keeps the edits.
  const handleSave = async () => {
    if (!site?.manifest || !formData) throw new Error('Form data is not ready.');

    const newManifest: Manifest = {
      ...site.manifest,
      title: formData.title.trim(),
      description: formData.description.trim(),
      author: formData.author.trim(),
      baseUrl: formData.baseUrl.trim(),
      discourageSearchEngines: formData.discourageSearchEngines ? true : undefined,
      logo: formData.logo,
      favicon: formData.favicon,
      theme: {
        ...site.manifest.theme,
        themeData: themeDataChanged ? themeData : site.manifest.theme.themeData
      }
    };

    await updateManifestAction(siteId, newManifest);
    toast.success('Site settings saved.');
    setHasChanges(false);
  };

  const pageTitle = `Settings - ${site?.manifest?.title || 'Loading...'}`;

  if (isLoading || !formData) {
    return (
      <>
        <title>{pageTitle}</title>
        <div className="p-6">Loading settings...</div>
      </>
    );
  }

  return (
    <>
      <title>{pageTitle}</title>
      <div className="space-y-6 max-w-2xl p-6">
        <div>
          <h1 className="text-2xl font-bold">Site details</h1>
          <p className="text-muted-foreground">Manage the core details and identity of your website.</p>
        </div>

        <div className="border-t pt-6">
          <SiteSettingsForm
            siteId={siteId}
            formData={formData}
            onFormChange={handleFormChange}
            themeDataSchema={themeDataSchema || undefined}
            themeData={themeData}
            onThemeDataChange={handleThemeDataChange}
          />
        </div>

        <StoragePersistenceStatus siteId={siteId} />
      </div>
      <UnsavedChangesBar dirty={hasChanges} onSave={handleSave} onDiscard={resetFromSite} />
    </>
  );
}
