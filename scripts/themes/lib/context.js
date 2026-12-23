import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

/** The Sparktype repo root (this file is scripts/themes/lib/context.js). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** Theme sources live in themes/<id>/src. */
export const THEMES_DIR = path.join(REPO_ROOT, 'themes');
/** Built themes are published here, where the app serves them. Generated and git-ignored. */
export const PUBLIC_THEMES_DIR = path.join(REPO_ROOT, 'public', 'themes');
/** Per-theme scratch build, used by validate and pack. */
const BUILD_CACHE_DIR = path.join(REPO_ROOT, 'node_modules', '.cache', 'sparktype-themes');

/** Lists theme ids (directories in themes/ that have a src/ folder). */
export async function listThemeIds() {
  const entries = await fs.readdir(THEMES_DIR, { withFileTypes: true }).catch(() => []);
  const ids = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const hasSrc = await fs.access(path.join(THEMES_DIR, e.name, 'src')).then(() => true, () => false);
    if (hasSrc) ids.push(e.name);
  }
  return ids.sort();
}

/**
 * Works out which theme a command applies to: an explicit id wins, otherwise
 * the current directory if it is inside themes/<id>.
 */
export async function resolveThemeRoot(themeArg, cwd = process.cwd()) {
  let id = themeArg;
  if (!id) {
    const rel = path.relative(THEMES_DIR, cwd);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) id = rel.split(path.sep)[0];
  }
  if (!id) {
    const ids = await listThemeIds();
    throw new Error(`No theme specified. Pass a theme id (${ids.join(', ') || 'none found'}) or run from inside a theme folder.`);
  }
  const themeRoot = path.join(THEMES_DIR, id);
  try {
    await fs.access(path.join(themeRoot, 'src'));
  } catch {
    throw new Error(`Theme "${id}" not found: expected ${themeRoot}/src`);
  }
  return themeRoot;
}

export async function resolveThemeContext(themeRoot) {
  const themeId = path.basename(themeRoot);
  return {
    themeRoot,
    themeId,
    srcDir: path.join(themeRoot, 'src'),
    distDir: path.join(BUILD_CACHE_DIR, themeId),
    sparktypeRoot: REPO_ROOT,
    targetDir: path.join(PUBLIC_THEMES_DIR, themeId),
  };
}
