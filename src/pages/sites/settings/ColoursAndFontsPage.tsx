// src/pages/sites/settings/ColoursAndFontsPage.tsx

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { type RJSFSchema } from '@rjsf/utils';
import { toast } from 'sonner';

import { useAppStore, type AppStore } from '@/core/state/useAppStore';
import { getJsonAsset } from '@/core/services/config/configHelpers.service';
import { getMergedThemeDataForForm } from '@/core/services/config/theme.service';
import { mergePalette } from '@/core/services/palette.service';
import {
  type Manifest,
  type PaletteColor,
  type ThemeConfig,
  type ThemeManifest,
} from '@/core/types';
import { contrastRatio } from '@/features/editor/components/widgets/colourValue';
import SchemaDrivenForm from '@/core/components/SchemaDrivenForm';
import UnsavedChangesBar from '@/features/settings/UnsavedChangesBar';
import { PaletteEditor } from '@/features/site-settings/components/PaletteEditor';
import { buildSavedTheme } from './appearanceSave';

/** The colour and font options the active theme defines in its `appearanceSchema`. */
const MIN_CONTRAST = 4.5;

/** Text colours the themes use, and what to call them in a warning. */
const TEXT_ON_BACKGROUND: { keys: string[]; label: string; verb: string }[] = [
  { keys: ['--color-text'], label: 'Body text', verb: 'is' },
  { keys: ['--color-headings', '--color-heading'], label: 'Headings', verb: 'are' },
];

/** Warnings for text colours that are hard to read on the page background. Never blocks saving. */
function contrastWarnings(config: Record<string, unknown>): string[] {
  const background = config['--color-background'];
  if (typeof background !== 'string') return [];
  const warnings: string[] = [];
  for (const { keys, label, verb } of TEXT_ON_BACKGROUND) {
    const colour = keys.map((key) => config[key]).find((value) => typeof value === 'string') as string | undefined;
    const ratio = colour ? contrastRatio(colour, background) : null;
    if (ratio !== null && ratio < MIN_CONTRAST) {
      warnings.push(`${label} ${verb} hard to read on the page background. Aim for a contrast of ${MIN_CONTRAST}:1 or more.`);
    }
  }
  return warnings;
}

export default function ColoursAndFontsPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const updateManifest = useAppStore((state: AppStore) => state.updateManifest);

  const [isLoading, setIsLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  const [schema, setSchema] = useState<RJSFSchema | null>(null);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [themePalette, setThemePalette] = useState<PaletteColor[]>([]);
  const [sitePalette, setSitePalette] = useState<PaletteColor[]>([]);
  // Colour fields whose text is not a colour yet, by field id, with the field's name.
  const [invalidColours, setInvalidColours] = useState<Record<string, string>>({});

  const reportColourValidity = useCallback((id: string, name: string, invalid: boolean) => {
    setInvalidColours((current) => {
      if (invalid === (id in current)) return current;
      const next = { ...current };
      if (invalid) next[id] = name;
      else delete next[id];
      return next;
    });
  }, []);
  const formContext = useMemo(() => ({ reportColourValidity }), [reportColourValidity]);

  // Puts the form back to what is stored: on opening, when the stored site changes, and for Discard.
  const loadFromSite = useCallback(async () => {
    if (!site) return;
    setIsLoading(true);
    try {
      const { schema: themeSchema, initialConfig } = await getMergedThemeDataForForm(
        site.manifest.theme.name || 'default',
        site.manifest.theme.config || {},
        undefined,
        siteId,
      );
      const themeManifest = await getJsonAsset<ThemeManifest>(
        { siteId },
        'theme',
        site.manifest.theme.name || 'default',
        'theme.json',
      );
      setSchema(themeSchema);
      setFormData(initialConfig);
      setThemePalette(themeManifest?.palette ?? []);
      setSitePalette(site.manifest.theme.palette ?? []);
    } catch (error) {
      console.error('Failed to load colours and fonts:', error);
      toast.error('Failed to load colours and fonts');
    } finally {
      setIsLoading(false);
      setHasChanges(false);
    }
  }, [site, siteId]);

  useEffect(() => {
    void loadFromSite();
  }, [loadFromSite]);

  const handleFormChange = useCallback((data: object) => {
    setFormData(data as Record<string, unknown>);
    setHasChanges(true);
  }, []);

  const handlePaletteChange = useCallback((next: PaletteColor[]) => {
    setSitePalette(next);
    setHasChanges(true);
  }, []);

  // Rejects when the save fails: the save bar says so, and keeps the edits.
  const handleSave = async () => {
    if (!site?.manifest) throw new Error('Site data not available.');
    const manifest: Manifest = {
      ...site.manifest,
      theme: buildSavedTheme(
        site.manifest.theme,
        site.manifest.theme.name,
        formData as ThemeConfig['config'],
        sitePalette,
      ),
    };
    await updateManifest(siteId, manifest);
    setHasChanges(false);
    toast.success('Colours and fonts saved.');
  };

  const pageTitle = `Colours and fonts - ${site?.manifest?.title || 'Loading...'}`;
  const warnings = contrastWarnings(formData);
  const firstInvalid = Object.values(invalidColours)[0];
  const hasFields = Boolean(schema?.properties && Object.keys(schema.properties).length > 0);

  return (
    <>
      <title>{pageTitle}</title>
      <div className="max-w-2xl space-y-6 p-6">
        <div>
          <h1 className="text-2xl font-bold">Colours and fonts</h1>
          <p className="text-muted-foreground">Set the colours and type your theme uses.</p>
        </div>

        <div className="border-t pt-6">
          {isLoading ? (
            <p className="text-muted-foreground">Loading...</p>
          ) : hasFields && schema ? (
            <div className="space-y-6">
              <SchemaDrivenForm schema={schema} formData={formData} onFormChange={handleFormChange} formContext={formContext} />
              {warnings.length > 0 && (
                <div role="status" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  {warnings.map((warning) => <p key={warning}>{warning}</p>)}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">This theme has no colour or font options.</p>
          )}
        </div>

        {!isLoading && (
          <div className="space-y-4 border-t pt-6">
            <div>
              <h2 className="text-lg font-medium">Palette</h2>
              <p className="text-sm text-muted-foreground">
                Colours for callouts, calls to action and columns. Restyle a theme colour or add
                your own.
              </p>
            </div>
            <PaletteEditor
              palette={mergePalette(themePalette, sitePalette)}
              themePalette={themePalette}
              onChange={handlePaletteChange}
            />
          </div>
        )}
      </div>
      <UnsavedChangesBar
        dirty={hasChanges}
        onSave={handleSave}
        onDiscard={() => void loadFromSite()}
        invalidMessage={firstInvalid ? `Enter a 6-digit colour for ${firstInvalid}, like #0d6efd.` : undefined}
      />
    </>
  );
}
