import fs from 'fs/promises';
import path from 'path';
import { build } from 'vite';
import { fileURLToPath } from 'url';

const VITE_CONFIG = fileURLToPath(new URL('../vite.config.js', import.meta.url));

/** Builds src/styles.css into <distDir>/styles.css, emptying distDir first. */
export function buildCss(context) {
  return build({
    root: context.themeRoot,
    configFile: VITE_CONFIG,
    logLevel: 'warn',
    build: {
      outDir: context.distDir,
      rollupOptions: { input: path.join(context.srcDir, 'styles.css') },
    },
  });
}

/**
 * Local files that styles.css pulls in with `@import './x.css'`. Vite inlines them into the built
 * stylesheet, so shipping the raw files too would only add unreferenced files. A file the
 * theme.json declares is still shipped.
 */
async function inlinedImports(context) {
  const css = await fs.readFile(path.join(context.srcDir, 'styles.css'), 'utf8');
  const manifest = await fs.readFile(path.join(context.srcDir, 'theme.json'), 'utf8');
  const skipped = new Set();
  for (const [, file] of css.matchAll(/@import\s+['"]\.\/([^'"]+)['"]/g)) {
    if (!manifest.includes(`"${file}"`)) skipped.add(path.join(context.srcDir, file));
  }
  return skipped;
}

/** Copies everything except the Tailwind source and the CSS it inlines (Vite already built styles.css). */
export async function copySrcToDist(context) {
  const skipped = await inlinedImports(context);
  skipped.add(path.join(context.srcDir, 'styles.css'));
  await fs.cp(context.srcDir, context.distDir, {
    recursive: true,
    force: true,
    filter: (src) => !skipped.has(src),
  });
}

/** Builds the theme into the scratch directory: Tailwind CSS plus the copied templates. */
export async function bundleTheme(context) {
  await buildCss(context);
  await copySrcToDist(context);
}

/** Replaces public/themes/<id> with the built theme, so deleted source files don't linger. */
export async function publishTheme(context) {
  await fs.rm(context.targetDir, { recursive: true, force: true });
  await fs.mkdir(path.dirname(context.targetDir), { recursive: true });
  await fs.cp(context.distDir, context.targetDir, { recursive: true });
}
