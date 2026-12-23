import fs from 'fs/promises';
import path from 'path';

// Keeps the file lists in theme.json and layouts/*/layout.json in step with what
// is on disk. Only the `files` / `layouts` arrays are touched, and the rest of
// each manifest keeps its formatting.

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function listFiles(dir, ext) {
  try {
    const names = await fs.readdir(dir);
    return names.filter((n) => n.endsWith(ext)).sort();
  } catch {
    return [];
  }
}

/** Existing entries keep their order; vanished ones drop out; new ones are appended. */
function mergeOrdered(existing, wanted, key) {
  const wantedKeys = new Set(wanted.map(key));
  const kept = existing.filter((e) => wantedKeys.has(key(e)));
  const keptKeys = new Set(kept.map(key));
  return [...kept, ...wanted.filter((w) => !keptKeys.has(key(w)))];
}

/** Finds the text span of a top-level (2-space indented) array value for `key`. */
function findArraySpan(src, key) {
  const m = new RegExp(`^  "${key}"\\s*:\\s*\\[`, 'm').exec(src);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  let depth = 0;
  let inString = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return { start, end: i + 1 };
  }
  return null;
}

function formatEntry(entry) {
  if (typeof entry !== 'object' || entry === null) return JSON.stringify(entry);
  const parts = Object.entries(entry).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`);
  return `{ ${parts.join(', ')} }`;
}

function renderArray(items, { inline, indent = '    ', closeIndent = '  ' }) {
  if (inline) return `[${items.map((i) => JSON.stringify(i)).join(', ')}]`;
  if (items.length === 0) return '[]';
  return `[\n${items.map((i) => `${indent}${formatEntry(i)}`).join(',\n')}\n${closeIndent}]`;
}

function replaceArray(src, key, items) {
  const span = findArraySpan(src, key);
  if (!span) {
    // Unconventional formatting (or key missing): fall back to re-serialising the file.
    const json = JSON.parse(src);
    json[key] = items;
    return `${JSON.stringify(json, null, 2)}\n`;
  }
  // Strings stay inline if they started that way; object entries always go one per line.
  const inline = !src.slice(span.start, span.end).includes('\n') && items.every((i) => typeof i !== 'object');
  return src.slice(0, span.start) + renderArray(items, { inline }) + src.slice(span.end);
}

async function syncThemeManifest(context) {
  const manifestPath = path.join(context.srcDir, 'theme.json');
  const src = await fs.readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(src);

  const wantedFiles = [
    { path: 'theme.json', type: 'manifest' },
    { path: 'base.hbs', type: 'base' },
    ...(manifest.stylesheets ?? []).map((s) => ({ path: s.path, type: 'stylesheet' })),
    ...(await listFiles(path.join(context.srcDir, 'partials'), '.hbs')).map((f) => ({
      path: `partials/${f}`,
      type: 'partial',
      name: f.replace(/\.hbs$/, ''),
    })),
  ];

  const layoutIds = [];
  for (const name of (await fs.readdir(path.join(context.srcDir, 'layouts')).catch(() => [])).sort()) {
    if (await exists(path.join(context.srcDir, 'layouts', name, 'layout.json'))) layoutIds.push(name);
  }

  const files = mergeOrdered(manifest.files ?? [], wantedFiles, (f) => f.path);
  const layouts = mergeOrdered(manifest.layouts ?? [], layoutIds, (l) => l);

  let next = replaceArray(src, 'files', files);
  next = replaceArray(next, 'layouts', layouts);
  return { path: manifestPath, before: src, after: next, layoutIds };
}

async function syncLayoutManifest(context, layoutId) {
  const dir = path.join(context.srcDir, 'layouts', layoutId);
  const manifestPath = path.join(dir, 'layout.json');
  const src = await fs.readFile(manifestPath, 'utf8');
  const manifest = JSON.parse(src);

  const wanted = [
    { path: 'layout.json', type: 'manifest' },
    ...((await exists(path.join(dir, 'index.hbs'))) ? [{ path: 'index.hbs', type: 'template' }] : []),
    ...(await listFiles(path.join(dir, 'partials'), '.hbs')).map((f) => ({ path: `partials/${f}`, type: 'partial' })),
  ];
  const files = mergeOrdered(manifest.files ?? [], wanted, (f) => f.path);
  return { path: manifestPath, before: src, after: replaceArray(src, 'files', files), manifest };
}

/**
 * Computes (and with write=true applies) manifest updates.
 * Returns { changes, notes }: changes are files that differ; notes are things
 * sync can't fix for you (e.g. a partial that isn't declared as a selectable variant).
 */
export async function syncManifests(context, { write = true } = {}) {
  const results = [];
  const theme = await syncThemeManifest(context);
  results.push(theme);
  const notes = [];

  for (const id of theme.layoutIds) {
    const layout = await syncLayoutManifest(context, id);
    results.push(layout);
    const declared = new Set((layout.manifest.partials ?? []).map((p) => p.path));
    const onDisk = await listFiles(path.join(context.srcDir, 'layouts', id, 'partials'), '.hbs');
    for (const f of onDisk) {
      if (!declared.has(`partials/${f}`)) {
        notes.push(`layouts/${id}: partials/${f} is not declared in layout.json "partials" (internal partial, or add it as a selectable variant)`);
      }
    }
  }

  const changes = results.filter((r) => r.before !== r.after);
  if (write) {
    for (const c of changes) await fs.writeFile(c.path, c.after);
  }
  return { changes: changes.map((c) => path.relative(context.themeRoot, c.path)), notes };
}
