// Single source for the font choices offered by Sparktype themes. Generates the
// appearance enums in theme.json, the --font-family-* stacks in styles.css and
// the @font-face rules in font-faces.css. Web fonts load from the Fontsource CDN
// (cdn.jsdelivr.net), which Sparktype's theme validator allows.

export const SYSTEM_FONTS = [
  { id: 'system-sans', label: 'System sans', category: 'sans' },
  { id: 'system-serif', label: 'System serif', category: 'serif' },
];

// `slug` is the Fontsource package name; `weights` are the files we load.
export const WEB_FONTS = [
  { id: 'inter', label: 'Inter', family: 'Inter', category: 'sans', slug: 'inter', weights: [400, 700] },
  { id: 'geist', label: 'Geist', family: 'Geist', category: 'sans', slug: 'geist', weights: [400, 700] },
  { id: 'geist-mono', label: 'Geist Mono', family: 'Geist Mono', category: 'mono', slug: 'geist-mono', weights: [400, 700] },
  { id: 'special-gothic', label: 'Special Gothic', family: 'Special Gothic', category: 'sans', slug: 'special-gothic', weights: [400, 700] },
  { id: 'ibm-plex-sans', label: 'IBM Plex Sans', family: 'IBM Plex Sans', category: 'sans', slug: 'ibm-plex-sans', weights: [400, 700] },
  { id: 'ibm-plex-serif', label: 'IBM Plex Serif', family: 'IBM Plex Serif', category: 'serif', slug: 'ibm-plex-serif', weights: [400, 700] },
  { id: 'ibm-plex-mono', label: 'IBM Plex Mono', family: 'IBM Plex Mono', category: 'mono', slug: 'ibm-plex-mono', weights: [400, 700] },
  { id: 'instrument-serif', label: 'Instrument Serif', family: 'Instrument Serif', category: 'serif', slug: 'instrument-serif', weights: [400] },
  { id: 'instrument-sans', label: 'Instrument Sans', family: 'Instrument Sans', category: 'sans', slug: 'instrument-sans', weights: [400, 700] },
  { id: 'gentium-book-plus', label: 'Gentium Book Plus', family: 'Gentium Book Plus', category: 'serif', slug: 'gentium-book-plus', weights: [400, 700] },
  { id: 'playfair-display', label: 'Playfair Display', family: 'Playfair Display', category: 'serif', slug: 'playfair-display', weights: [400, 700] },
  { id: 'fraunces', label: 'Fraunces', family: 'Fraunces', category: 'serif', slug: 'fraunces', weights: [400, 700, 800] },
];

// Fonts already on most computers: a CSS stack, nothing to download.
export const LOCAL_FONTS = [
  { id: 'trebuchet', label: 'Trebuchet', category: 'sans', stack: `'Trebuchet MS', Arial, sans-serif` },
];

export const ALL_FONTS = [...SYSTEM_FONTS, ...LOCAL_FONTS, ...WEB_FONTS];

/** Resolves ids to catalogue entries, always keeping the two system fonts first. */
export function pickFonts(ids) {
  if (!ids || ids === 'all') return ALL_FONTS;
  const wanted = new Set(ids);
  const unknown = [...wanted].filter((id) => !ALL_FONTS.some((f) => f.id === id));
  if (unknown.length) throw new Error(`Unknown font id(s): ${unknown.join(', ')}. Available: ${[...LOCAL_FONTS, ...WEB_FONTS].map((f) => f.id).join(', ')}`);
  return [...SYSTEM_FONTS, ...[...LOCAL_FONTS, ...WEB_FONTS].filter((f) => wanted.has(f.id))];
}

const varName = (font) => `var(--font-family-${font.id})`;

/** theme.json property for a font picker (headings or body). */
export function fontSchemaProperty(fonts, { title, description, defaultId }) {
  return {
    type: 'string',
    title,
    description,
    enum: fonts.map(varName),
    enumNames: fonts.map((f) => f.label),
    default: `var(--font-family-${defaultId})`,
  };
}

/** The `--font-family-*` custom properties for styles.css (6-space indented, inside :root). */
export function fontStacksCss(fonts, { headings, body }) {
  const stack = (f) => `var(--font-stack-system-${f.category})`;
  const lines = [
    `--font-stack-system-sans: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol';`,
    `--font-stack-system-serif: ui-serif, Georgia, Cambria, 'Times New Roman', Times, serif;`,
    `--font-stack-system-mono: ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;`,
    `--font-family-system-sans: var(--font-stack-system-sans);`,
    `--font-family-system-serif: var(--font-stack-system-serif);`,
    ...fonts
      .filter((f) => f.family || f.stack)
      .map((f) => `--font-family-${f.id}: ${f.stack ?? `'${f.family}', ${stack(f)}`};`),
    `--font-headings: var(--font-family-${headings});`,
    `--font-body: var(--font-family-${body});`,
  ];
  return lines.map((l) => `    ${l}`).join('\n');
}

/** font-faces.css: one @font-face per family and weight. */
export function fontFacesCss(fonts) {
  const blocks = [];
  for (const f of fonts.filter((x) => x.family)) {
    for (const weight of f.weights) {
      const url = (ext) => `https://cdn.jsdelivr.net/fontsource/fonts/${f.slug}@latest/latin-${weight}-normal.${ext}`;
      blocks.push(
        `@font-face {
  font-family: '${f.family}';
  font-style: normal;
  font-weight: ${weight};
  font-display: swap;
  src:
    url('${url('woff2')}') format('woff2'),
    url('${url('woff')}') format('woff');
}
`
      );
    }
  }
  return blocks.join('\n');
}
