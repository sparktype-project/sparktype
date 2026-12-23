#!/usr/bin/env node
// Scaffolds a new theme: npm run themes:new -- [--name "My theme"] [--id my] [--fonts all|inter,geist] [--headings inter] [--body gentium-book-plus]
// Anything not passed as a flag is asked for interactively.
import fs from 'fs/promises';
import path from 'path';
import readline from 'readline/promises';
import { fileURLToPath } from 'url';
import { REPO_ROOT, THEMES_DIR, listThemeIds, resolveThemeContext } from './lib/context.js';
import { ALL_FONTS, WEB_FONTS, pickFonts, fontSchemaProperty, fontStacksCss, fontFacesCss } from './lib/fonts.js';
import { blockStylesPath } from './lib/blockStyles.js';
import { syncManifests } from './lib/sync.js';

const TEMPLATE_DIR = fileURLToPath(new URL('./templates/theme', import.meta.url));

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) flags[key] = true;
    else { flags[key] = next; i++; }
  }
  return flags;
}

const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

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
  const flags = parseFlags(process.argv.slice(2));
  const interactive = process.stdin.isTTY && !flags.yes;
  const rl = interactive ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
  const ask = async (question, fallback) => {
    if (!rl) return fallback;
    const answer = (await rl.question(`${question}${fallback ? ` (${fallback})` : ''}: `)).trim();
    return answer || fallback;
  };

  try {
    const name = typeof flags.name === 'string' ? flags.name : await ask('Theme name', undefined);
    if (!name) throw new Error('A theme name is required (--name "My theme").');

    const id = slugify(typeof flags.id === 'string' ? flags.id : await ask('Theme id', slugify(name).replace(/-theme$/, '')));
    if (!id) throw new Error('Could not derive a theme id; pass --id.');
    if ((await listThemeIds()).includes(id)) throw new Error(`Theme "${id}" already exists.`);

    if (rl && flags.fonts === undefined) {
      console.log(`Available fonts: ${WEB_FONTS.map((f) => f.id).join(', ')}`);
    }
    const fontsArg = typeof flags.fonts === 'string' ? flags.fonts : await ask('Fonts to include (comma-separated ids, or "all")', 'all');
    const fonts = pickFonts(fontsArg === 'all' ? 'all' : fontsArg.split(',').map((s) => s.trim()).filter(Boolean));
    const has = (fid) => fonts.some((f) => f.id === fid);

    const headings = typeof flags.headings === 'string' ? flags.headings : await ask('Headings font', has('inter') ? 'inter' : 'system-sans');
    const body = typeof flags.body === 'string' ? flags.body : await ask('Body font', has('gentium-book-plus') ? 'gentium-book-plus' : 'system-serif');
    for (const f of [headings, body]) {
      if (!has(f)) throw new Error(`Font "${f}" is not in the selected set (${fonts.map((x) => x.id).join(', ')}).`);
    }

    const themeRoot = path.join(THEMES_DIR, id);
    await copyTemplate(TEMPLATE_DIR, themeRoot, {
      __THEME_NAME__: name,
      __THEME_ID__: id,
      __HEADINGS__: headings,
      __BODY__: body,
      __MONO__: has('geist-mono') ? 'var(--font-family-geist-mono)' : 'var(--font-stack-system-mono)',
      __FONT_STACKS__: fontStacksCss(fonts, { headings, body }),
    });

    const src = path.join(themeRoot, 'src');
    await fs.writeFile(path.join(src, 'font-faces.css'), fontFacesCss(fonts));
    await fs.copyFile(blockStylesPath, path.join(src, 'blocks.css'));

    // Font pickers in theme.json come from the same catalogue as the CSS.
    const manifestPath = path.join(src, 'theme.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const props = manifest.appearanceSchema.properties;
    props['--font-headings'] = fontSchemaProperty(fonts, { title: 'Headings style', description: 'Choose the font family for all headlines.', defaultId: headings });
    props['--font-body'] = fontSchemaProperty(fonts, { title: 'Body text style', description: 'Choose the font family for all paragraphs and lists.', defaultId: body });
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    await syncManifests(await resolveThemeContext(themeRoot));

    console.log(`\nCreated ${path.relative(REPO_ROOT, themeRoot)}/ (${fonts.length} fonts, layout: page)\n`);
    console.log('Next steps:');
    console.log(`  npm run themes:watch -- ${id}      # rebuild into public/themes/${id} on every change`);
    console.log(`  npm run themes:layout -- ${id} <layout-id> --type page|item|list`);
    console.log(`  npm run themes:validate -- ${id}   # check against Sparktype's import validator`);
    console.log(`  npm run themes:pack -- ${id}       # zip for importing into Sparktype`);
    console.log(`\nThe theme only appears in the app once it is added to CORE_THEMES in src/config/editorConfig.ts.`);
    console.log('To try it without code changes, import the zip from "pack".');
  } finally {
    rl?.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
