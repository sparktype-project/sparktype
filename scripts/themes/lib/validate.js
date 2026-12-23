import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

// Runs Sparktype's real theme validator (the one used when importing a theme)
// against a built theme folder. The validator is TypeScript inside the app, so
// it is bundled on the fly with Sparktype's own esbuild and node_modules.

const TEXT_EXTENSIONS = new Set(['.hbs', '.json', '.css', '.js', '.mjs', '.svg', '.md', '.txt']);
const SKIP_NAMES = new Set(['.DS_Store']);

/** Bundles Sparktype's theme validation + archive checks (the import path's pure parts). */
export async function loadValidator(sparktypeRoot) {
  const esbuild = await import('esbuild'); // installed with Vite

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sparktype-validator-'));
  const outfile = path.join(tmp, 'validator.cjs');
  try {
    await esbuild.build({
      stdin: {
        contents: [
          `export * from './themeValidation.service';`,
          `export { checkThemeArchive } from './themeArchiveChecks';`,
          `export { listZipEntries } from './zipCentralDirectory';`,
        ].join('\n'),
        resolveDir: path.join(sparktypeRoot, 'src/core/services'),
        loader: 'ts',
      },
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      alias: { '@': path.join(sparktypeRoot, 'src') },
      logLevel: 'silent',
    });
    return createRequire(import.meta.url)(outfile);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

/** Reads a directory into the Map<path, string | Blob> shape the validator expects. */
export async function readThemeFiles(dir) {
  const files = new Map();
  async function walk(current) {
    for (const entry of await fs.readdir(current, { withFileTypes: true })) {
      if (SKIP_NAMES.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        const rel = path.relative(dir, full).split(path.sep).join('/');
        const buf = await fs.readFile(full);
        files.set(rel, TEXT_EXTENSIONS.has(path.extname(rel).toLowerCase()) ? buf.toString('utf8') : new Blob([buf]));
      }
    }
  }
  await walk(dir);
  return files;
}

export async function validateThemeDir(context) {
  const { validateThemePackage } = await loadValidator(context.sparktypeRoot);
  const files = await readThemeFiles(context.distDir);
  const result = await validateThemePackage(files);
  return { result, fileCount: files.size };
}
