import fs from 'fs/promises';
import path from 'path';
import JSZip from 'jszip';
import { REPO_ROOT } from './context.js';
import { loadValidator, readThemeFiles } from './validate.js';

const FIXED_DATE = new Date('2020-01-01T00:00:00Z'); // keeps zips reproducible

/**
 * Zips a built theme (dist/) for import into Sparktype, then runs the importer's
 * own archive checks (entry count, sizes, hostile names, file types) on the result.
 */
export async function packTheme(context) {
  const { listZipEntries, checkThemeArchive } = await loadValidator(context.sparktypeRoot);
  const files = await readThemeFiles(context.distDir);

  const zip = new JSZip();
  for (const rel of [...files.keys()].sort()) {
    const data = await fs.readFile(path.join(context.distDir, rel));
    zip.file(rel, data, { date: FIXED_DATE, createFolders: false });
  }
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });

  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const listing = listZipEntries(arrayBuffer, 500);
  const problems = listing ? checkThemeArchive(listing) : [];

  const outDir = path.join(REPO_ROOT, 'dist-zips');
  const outFile = path.join(outDir, `${context.themeId}.zip`);
  if (problems.length === 0) {
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(outFile, buffer);
  }
  return { outFile, size: buffer.length, fileCount: files.size, problems };
}
