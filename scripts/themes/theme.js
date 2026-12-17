#!/usr/bin/env node
// Build, check, package and watch the themes in themes/.
//
//   node scripts/themes/theme.js <command> [theme-id | --all]
//   npm run themes:build            (all themes)
//   npm run themes:validate -- sparksite
//
// Inside a theme folder the id can be omitted.
import fs from 'fs';
import path from 'path';
import { resolveThemeRoot, resolveThemeContext, listThemeIds } from './lib/context.js';
import { bundleTheme, publishTheme } from './lib/bundle.js';
import { syncManifests } from './lib/sync.js';
import { validateThemeDir } from './lib/validate.js';
import { packTheme } from './lib/pack.js';

const COMMANDS = {
  // Regenerates the file/layout lists in theme.json and layout.json from disk.
  // --check reports drift without writing and exits 1 if anything is out of step.
  async sync(ctx, flags) {
    const check = flags.has('--check');
    const { changes, notes } = await syncManifests(ctx, { write: !check });
    for (const n of notes) console.warn(`note: ${n}`);
    if (changes.length === 0) {
      console.log(`${ctx.themeId}: manifests in sync`);
    } else {
      console.log(`${ctx.themeId}: ${check ? 'out of sync' : 'updated'}:\n  ${changes.join('\n  ')}`);
      if (check) process.exitCode = 1;
    }
  },

  // Builds, then runs Sparktype's real import validator on the build (--no-build skips the build).
  async validate(ctx, flags) {
    if (!flags.has('--no-build')) await bundleTheme(ctx);
    const { result, fileCount } = await validateThemeDir(ctx);
    const dedupe = (list) => [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())];
    for (const [w, n] of dedupe(result.warnings ?? [])) console.warn(`warning: ${w}${n > 1 ? ` (x${n})` : ''}`);
    for (const [e, n] of dedupe(result.errors)) console.error(`error: ${e}${n > 1 ? ` (x${n})` : ''}`);
    if (result.valid) {
      console.log(`${ctx.themeId}: valid (${fileCount} files, ${result.warnings?.length ?? 0} warnings)`);
    } else {
      console.error(`${ctx.themeId}: INVALID (${result.errors.length} errors)`);
      process.exitCode = 1;
    }
  },

  // Build, validate, then write dist-zips/<id>.zip, ready to import into Sparktype.
  async pack(ctx) {
    await COMMANDS.validate(ctx, new Set());
    if (process.exitCode) throw new Error(`Not packing ${ctx.themeId}: fix the validation errors above first.`);
    const { outFile, size, fileCount, problems } = await packTheme(ctx);
    if (problems.length) {
      for (const p of problems) console.error(`error: ${p}`);
      throw new Error(`Not packing ${ctx.themeId}: the archive would be rejected on import.`);
    }
    console.log(`Packed ${fileCount} files (${(size / 1024).toFixed(0)} KB) -> ${outFile}`);
  },

  // Builds the theme and publishes it to public/themes/<id>, where the app serves it.
  async build(ctx) {
    console.log(`Building ${ctx.themeId}...`);
    await bundleTheme(ctx);
    await publishTheme(ctx);
    console.log(`Built ${path.relative(process.cwd(), ctx.targetDir) || ctx.targetDir}`);
  },

  // Rebuilds and publishes on every change to src/. The dev server reloads on its own.
  async watch(ctx) {
    let running = false;
    let again = false;
    let timer;
    const rebuild = async () => {
      if (running) { again = true; return; }
      running = true;
      again = false;
      try {
        await COMMANDS.build(ctx);
      } catch (error) {
        console.error('Build failed:', error.message);
      } finally {
        running = false;
        if (again) rebuild();
      }
    };

    await rebuild();
    const watcher = fs.watch(ctx.srcDir, { recursive: true }, (event, file) => {
      if (!file || path.basename(file) === '.DS_Store') return;
      console.log(`${event}: ${ctx.themeId}/src/${file}`);
      clearTimeout(timer);
      timer = setTimeout(rebuild, 100);
    });
    console.log(`Watching ${ctx.themeId}...`);
    process.on('SIGINT', () => { watcher.close(); process.exit(0); });
  },
};

const [command, ...rest] = process.argv.slice(2);
const flags = new Set(rest.filter((a) => a.startsWith('--')));
const handler = COMMANDS[command];
if (!handler) {
  console.error(`Usage: theme.js <${Object.keys(COMMANDS).join('|')}> [theme-id | --all]`);
  process.exit(1);
}

async function insideTheme() {
  return resolveThemeRoot(undefined).then(() => true, () => false);
}

try {
  const all = rest.includes('--all') || (['build', 'watch'].includes(command) && !rest.some((a) => !a.startsWith('--')) && !(await insideTheme()));
  const themeArg = rest.find((a) => !a.startsWith('--'));
  const roots = all
    ? await Promise.all((await listThemeIds()).map((id) => resolveThemeRoot(id)))
    : [await resolveThemeRoot(themeArg)];
  for (const root of roots) await handler(await resolveThemeContext(root), flags);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
