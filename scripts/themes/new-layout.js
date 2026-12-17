#!/usr/bin/env node
// Adds a layout to a theme: npm run themes:layout -- <theme> <layout-id> --type page|item|list [--name "Layout name"]
//   page  single pages (about, contact)
//   item  one entry in a collection (blog post); ships card + full partials that list layouts render
//   list  a collection listing; renders each item through its item layout's card/full partial
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveThemeRoot, resolveThemeContext } from './lib/context.js';
import { syncManifests } from './lib/sync.js';

const TYPES = ['page', 'item', 'list'];

async function copyTemplate(from, to, replacements) {
  await fs.mkdir(to, { recursive: true });
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) await copyTemplate(src, dest, replacements);
    else {
      let text = await fs.readFile(src, 'utf8');
      for (const [token, value] of Object.entries(replacements)) text = text.split(token).join(value);
      await fs.writeFile(dest, text);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) { flags[args[i].slice(2)] = args[i + 1]; i++; }
    else positional.push(args[i]);
  }
  const [themeArg, layoutId] = positional;
  const type = flags.type;

  if (!themeArg || !layoutId || !TYPES.includes(type)) {
    throw new Error(`Usage: npm run themes:layout -- <theme> <layout-id> --type ${TYPES.join('|')} [--name "Layout name"]`);
  }
  if (!/^[a-z][a-z0-9-]*$/.test(layoutId)) throw new Error('Layout id must be lowercase letters, numbers and hyphens (e.g. "case-study").');

  const ctx = await resolveThemeContext(await resolveThemeRoot(themeArg));
  const target = path.join(ctx.srcDir, 'layouts', layoutId);
  try {
    await fs.access(target);
    throw new Error(`Layout "${layoutId}" already exists in ${ctx.themeId}.`);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  const name = flags.name ?? layoutId.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  await copyTemplate(fileURLToPath(new URL(`./templates/layouts/${type}`, import.meta.url)), target, { __LAYOUT_NAME__: name });

  const manifestPath = path.join(target, 'layout.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await syncManifests(ctx);

  console.log(`Added ${type} layout "${layoutId}" to themes/${ctx.themeId}/src/layouts/${layoutId}/ and registered it in theme.json`);
  if (type === 'list') console.log('List layouts render items through the collection\'s item layout (partials/card or partials/full), so you also need an item layout.');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
