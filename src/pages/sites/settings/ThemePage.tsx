// src/pages/sites/settings/ThemePage.tsx

import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { useAppStore, type AppStore } from '@/core/state/useAppStore';
import { getAvailableThemes } from '@/core/services/config/configHelpers.service';
import {
  getMergedThemeDataFieldsForForm,
  getMergedThemeDataForForm,
} from '@/core/services/config/theme.service';
import { importThemeFromZip } from '@/core/services/themeImport.service';
import { type Manifest, type ThemeConfig, type ThemeInfo } from '@/core/types';
import { Label } from '@/core/components/ui/label';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { Button } from '@/core/components/ui/button';
import ThemePreviewCard from '@/features/themes/ThemePreviewCard';
import ThemeImportReportDialog, {
  type ThemeImportReport,
} from '@/features/site-settings/components/ThemeImportReportDialog';

/** The current theme, a picker to switch it, and a way to add a theme package to this site. */
export default function ThemePage() {
  const { siteId = '' } = useParams<{ siteId: string }>();

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const updateManifest = useAppStore((state: AppStore) => state.updateManifest);

  const [pending, setPending] = useState<ThemeInfo | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [importReport, setImportReport] = useState<ThemeImportReport | null>(null);
  const [hasColours, setHasColours] = useState(false);
  const [hasHeaderFooter, setHasHeaderFooter] = useState(false);

  const themeName = site?.manifest.theme.name || 'default';
  const themes = site ? getAvailableThemes(site.manifest) : [];
  const current = themes.find((theme) => theme.path === themeName);
  const currentName = current?.name ?? themeName;

  // Which customisation pages the current theme has something for.
  useEffect(() => {
    if (!site) return;
    let cancelled = false;
    void (async () => {
      const colours = await getMergedThemeDataForForm(themeName, site.manifest.theme.config, undefined, siteId);
      const header = await getMergedThemeDataFieldsForForm(themeName, site.manifest.theme.themeData, undefined, siteId);
      if (cancelled) return;
      setHasColours(Boolean(colours.schema?.properties && Object.keys(colours.schema.properties).length));
      setHasHeaderFooter(Boolean(header.schema?.properties && Object.keys(header.schema.properties).length));
    })();
    return () => {
      cancelled = true;
    };
  }, [site, themeName, siteId]);

  // Saves at once: the confirmation is the "are you sure", so there is nothing left to leave unsaved.
  const switchTo = async (target: ThemeInfo) => {
    if (!site) return;
    setIsSwitching(true);
    try {
      const { initialConfig } = await getMergedThemeDataForForm(target.path, site.manifest.theme.config, themeName, siteId);
      const { initialData } = await getMergedThemeDataFieldsForForm(target.path, site.manifest.theme.themeData, themeName, siteId);
      const manifest: Manifest = {
        ...site.manifest,
        theme: { ...site.manifest.theme, name: target.path, config: initialConfig as ThemeConfig['config'], themeData: initialData },
      };
      await updateManifest(siteId, manifest);
      toast.success(`Switched to ${target.name}.`);
    } catch (error) {
      console.error('Failed to switch theme:', error);
      toast.error("Couldn't switch theme. Nothing was changed.");
    } finally {
      setIsSwitching(false);
      setPending(null);
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !site) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      toast.error('Please upload a .zip theme package.');
      return;
    }

    setIsUploading(true);
    try {
      const result = await importThemeFromZip(file, siteId);
      if (!result.success || !result.themeInfo) {
        setImportReport({
          fileName: file.name,
          errors: result.errors?.length ? result.errors : ['Theme import failed'],
          warnings: result.warnings ?? [],
        });
        return;
      }

      const existing = site.manifest.themes || [];
      const alreadyExists = existing.some((theme) => theme.path === result.themeInfo!.path);
      await updateManifest(siteId, {
        ...site.manifest,
        themes: [...existing.filter((theme) => theme.path !== result.themeInfo!.path), result.themeInfo],
      });

      if (result.warnings?.length) setImportReport({ fileName: file.name, errors: [], warnings: result.warnings });
      toast.success(
        alreadyExists
          ? `Theme "${result.themeInfo.name}" updated for this site.`
          : `Theme "${result.themeInfo.name}" imported for this site.`,
      );
    } catch (error) {
      console.error('Failed to import theme:', error);
      toast.error('Failed to import theme package');
    } finally {
      setIsUploading(false);
    }
  };

  const pageTitle = `Theme - ${site?.manifest?.title || 'Loading...'}`;

  return (
    <>
      <title>{pageTitle}</title>
      <div className="max-w-3xl space-y-8 p-6">
        <div>
          <h1 className="text-2xl font-bold">Theme</h1>
          <p className="text-muted-foreground">Choose how your site looks.</p>
        </div>

        <section className="flex flex-col gap-4 border-t pt-6 sm:flex-row">
          <div className="w-64 shrink-0">
            <ThemePreviewCard siteId={siteId} themeId={themeName} name={currentName} />
          </div>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">{currentName}</h2>
            <p className="text-sm text-muted-foreground">Current theme</p>
            <div className="flex flex-col gap-1 text-sm">
              {hasColours && (
                <Link className="underline underline-offset-4" to={`/sites/${siteId}/settings/colours`}>Colours and fonts</Link>
              )}
              {hasHeaderFooter && (
                <Link className="underline underline-offset-4" to={`/sites/${siteId}/settings/header-footer`}>Header and footer</Link>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3 border-t pt-6">
          <h2 className="text-lg font-semibold">All themes</h2>
          <ul aria-label="Themes" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {themes.map((theme) => {
              const isCurrent = theme.path === themeName;
              return (
                <li key={theme.path}>
                  <button
                    type="button"
                    aria-pressed={isCurrent}
                    disabled={isCurrent || isSwitching}
                    onClick={() => setPending(theme)}
                    className="w-full space-y-2 rounded-lg border p-2 text-left enabled:hover:bg-muted/50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
                  >
                    <ThemePreviewCard siteId={siteId} themeId={theme.path} name={theme.name} />
                    <span className="flex items-center justify-between px-1 text-sm font-medium">
                      {theme.name}
                      {isCurrent && <span className="text-xs font-normal text-muted-foreground">Current</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="space-y-2 border-t pt-6">
          <Label htmlFor="theme-zip-upload">Upload a theme (.zip)</Label>
          <input
            id="theme-zip-upload"
            type="file"
            accept=".zip,application/zip"
            onChange={handleUpload}
            disabled={isUploading}
            className="block w-full text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Upload a built and zipped theme package. Uploaded themes are only available to this site.
          </p>
        </section>
      </div>

      <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open && !isSwitching) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch to {pending?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Your pages and content stay as they are. Colours, fonts and header and footer content carry over where
              {' '}{pending?.name} has a matching option.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSwitching}>Cancel</AlertDialogCancel>
            <Button disabled={isSwitching} onClick={() => pending && void switchTo(pending)}>Switch theme</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ThemeImportReportDialog report={importReport} onClose={() => setImportReport(null)} />
    </>
  );
}
