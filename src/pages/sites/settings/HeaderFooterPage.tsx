// src/pages/sites/settings/HeaderFooterPage.tsx

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { type RJSFSchema } from '@rjsf/utils';
import { toast } from 'sonner';

import { useAppStore, type AppStore } from '@/core/state/useAppStore';
import { getMergedThemeDataFieldsForForm } from '@/core/services/config/theme.service';
import { HtmlSanitizerService } from '@/core/services/htmlSanitizer.service';
import { type Manifest } from '@/core/types';
import SchemaDrivenForm from '@/core/components/SchemaDrivenForm';
import UnsavedChangesBar from '@/features/settings/UnsavedChangesBar';

/** The content fields the active theme defines in its `themeDataSchema`, such as header and footer. */
export default function HeaderFooterPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const updateManifest = useAppStore((state: AppStore) => state.updateManifest);

  const [isLoading, setIsLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  const [schema, setSchema] = useState<RJSFSchema | null>(null);
  const [data, setData] = useState<Record<string, unknown>>({});

  // Puts the form back to what is stored: on opening, when the stored site changes, and for Discard.
  const loadFromSite = useCallback(async () => {
    if (!site) return;
    setIsLoading(true);
    try {
      const { schema: themeSchema, initialData } = await getMergedThemeDataFieldsForForm(
        site.manifest.theme.name || 'default',
        site.manifest.theme.themeData || {},
        undefined,
        siteId,
      );
      setSchema(themeSchema);
      setData(initialData);
    } catch (error) {
      console.error('Failed to load header and footer:', error);
      toast.error('Failed to load header and footer');
    } finally {
      setIsLoading(false);
      setHasChanges(false);
    }
  }, [site, siteId]);

  useEffect(() => {
    void loadFromSite();
  }, [loadFromSite]);

  const handleChange = useCallback((next: object) => {
    setData(HtmlSanitizerService.sanitizeThemeData(next as Record<string, unknown>));
    setHasChanges(true);
  }, []);

  // Rejects when the save fails: the save bar says so, and keeps the edits.
  const handleSave = async () => {
    if (!site?.manifest) throw new Error('Site data not available.');
    const manifest: Manifest = {
      ...site.manifest,
      theme: { ...site.manifest.theme, themeData: data },
    };
    await updateManifest(siteId, manifest);
    setHasChanges(false);
    toast.success('Header and footer saved.');
  };

  const pageTitle = `Header and footer - ${site?.manifest?.title || 'Loading...'}`;
  const hasFields = Boolean(schema?.properties && Object.keys(schema.properties).length > 0);

  return (
    <>
      <title>{pageTitle}</title>
      <div className="max-w-2xl space-y-6 p-6">
        <div>
          <h1 className="text-2xl font-bold">Header and footer</h1>
          <p className="text-muted-foreground">Add content to the header and footer of every page.</p>
        </div>

        <div className="border-t pt-6">
          {isLoading ? (
            <p className="text-muted-foreground">Loading...</p>
          ) : hasFields && schema ? (
            <SchemaDrivenForm schema={schema} formData={data} onFormChange={handleChange} liveValidate={false} />
          ) : (
            <p className="text-sm text-muted-foreground">This theme has no header or footer options.</p>
          )}
        </div>
      </div>
      <UnsavedChangesBar dirty={hasChanges} onSave={handleSave} onDiscard={() => void loadFromSite()} />
    </>
  );
}
