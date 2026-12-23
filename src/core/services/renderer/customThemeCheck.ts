import { CORE_THEMES } from '@/config/editorConfig';
import { getAllCustomThemeFiles } from '@/core/services/assetStorage.service';
import {
  isBlockedFileType,
  validateCSS,
  validateHandlebarsTemplate,
  validateThemeManifest,
} from '@/core/services/themeValidation.service';

const MAX_REPORTED = 3;

/**
 * Applies the security checks of a ZIP import to a stored custom theme. Import runs them
 * once, but a theme pulled from the server never passed through it, so the renderer asks
 * again. Nothing is changed or removed: an unsafe theme is only refused.
 */
export async function assertCustomThemeSafe(siteId: string, themeName: string): Promise<void> {
  if (CORE_THEMES.some((theme) => theme.path === themeName)) return;

  const errors: string[] = [];
  const files = await getAllCustomThemeFiles(siteId, themeName);

  for (const [path, content] of Object.entries(files)) {
    if (isBlockedFileType(path)) {
      errors.push(`Blocked file type: ${path}`);
      continue;
    }

    const isTemplate = path.endsWith('.hbs');
    const isStylesheet = path.endsWith('.css');
    if (!isTemplate && !isStylesheet && path !== 'theme.json') continue;

    const text = typeof content === 'string' ? content : await content.text();
    const result = isTemplate
      ? validateHandlebarsTemplate(text, path)
      : isStylesheet
        ? validateCSS(text, path)
        : validateThemeManifest(text);
    errors.push(...result.errors);
  }

  if (errors.length > 0) {
    throw new Error(
      `Custom theme "${themeName}" was not rendered: ${errors.slice(0, MAX_REPORTED).join('; ')}`,
    );
  }
}
