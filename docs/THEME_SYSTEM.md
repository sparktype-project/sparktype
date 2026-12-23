# Sparktype theme system

> **Note:** parts of this document are out of date. For building themes, see the Themes section of the README and `.claude/skills/sparktype-theme`; the sources are in `themes/`. For how rendering and helpers actually behave, read `src/core/services/renderer/`.

## Overview

The Sparktype theme system uses **Handlebars templates** to render markdown content into static HTML sites. The system has a hierarchical structure:

1. **Themes** - Self-contained packages providing:
   - Global site wrapper (header, footer, base HTML shell)
   - Appearance configuration (colours, fonts, spacing)
   - Complete collection of layouts for different content types
   - Theme-specific stylesheets and assets

2. **Layouts** - Content-specific templates stored inside themes that format:
   - Individual pages (about, contact, standard content)
   - Collection items (blog posts, portfolio pieces)
   - Collection listings (blog archive, portfolio grid)

**Key architectural principle:** Layouts are not standalone; they are tightly coupled to their parent theme. When users select a theme, they gain access to that theme's complete set of layouts.

This document traces the complete flow from source templates in the `public/themes/` folder through to the final published static site.

---

## Architecture

### 1. Theme structure (`public/themes/`)

Themes provide the overall page shell, global components, and layouts. Each theme is a self-contained directory containing all its layouts:

```
public/themes/
├── sparksite/
│   ├── theme.json           # Theme manifest and configuration
│   ├── base.hbs             # Main HTML wrapper template
│   ├── styles.css           # Main theme stylesheet
│   ├── variables.css        # CSS variables for theming
│   ├── partials/
│   │   ├── head.hbs         # <head> section template
│   │   ├── header.hbs       # Site header/navigation
│   │   └── footer.hbs       # Site footer
│   └── layouts/             # Layouts provided by this theme
│       ├── page/
│       │   ├── layout.json
│       │   └── index.hbs
│       ├── blog-post/
│       │   ├── layout.json
│       │   ├── index.hbs
│       │   └── partials/
│       │       └── card.hbs
│       └── list-view/
│           ├── layout.json
│           └── index.hbs
└── sparkdocs/
    ├── theme.json
    ├── base.hbs
    ├── styles.css
    ├── variables.css
    ├── partials/
    │   ├── head.hbs
    │   ├── header.hbs
    │   ├── sidebar.hbs      # Docs-specific sidebar
    │   └── footer.hbs
    └── layouts/             # Layouts for documentation theme
        ├── docs-page/
        │   ├── layout.json
        │   └── index.hbs
        └── docs-listing/
            ├── layout.json
            └── index.hbs
```

#### Theme manifest (`theme.json`)

Defines theme metadata, files, appearance settings, available layouts, and optional theme-specific data:

```json
{
  "name": "Sparkdocs",
  "version": "1.0.0",
  "files": [
    { "path": "theme.json", "type": "manifest" },
    { "path": "base.hbs", "type": "base" },
    { "path": "styles.css", "type": "stylesheet" },
    { "path": "variables.css", "type": "stylesheet" },
    { "path": "partials/head.hbs", "type": "partial", "name": "head" },
    { "path": "partials/header.hbs", "type": "partial", "name": "header" },
    { "path": "partials/footer.hbs", "type": "partial", "name": "footer" }
  ],
  "stylesheets": [
    { "path": "styles.css", "type": "main" }
  ],
  "layouts": ["docs-page", "docs-listing", "page", "blog-post"],
  "appearanceSchema": {
    "type": "object",
    "properties": {
      "color_background": { "type": "string", "format": "color", "default": "#ffffff" },
      "color_text": { "type": "string", "format": "color", "default": "#333333" },
      "font_headings": { "type": "string", "enum": ["Inter", "Geist", ...] }
    }
  },
  "themeDataSchema": {
    "type": "object",
    "properties": {
      "header_content": { "type": "string", "format": "textarea" },
      "footer_content": { "type": "string", "format": "textarea" }
    }
  },
  "image_presets": {
    "thumbnail": { "width": 300, "height": 200, "crop": "fill" },
    "page_display": { "width": 960, "height": 360, "crop": "fill" }
  }
}
```

**Key fields:**
- `layouts` - Array of layout IDs provided by this theme (found in `layouts/` subdirectory)
- `appearanceSchema` - User-configurable appearance settings (colours, fonts, spacing)
- `themeDataSchema` - Custom data fields specific to the theme (footer text, links, etc.)
- `image_presets` - Theme-specific image sizing presets (override core presets)

#### Base template (`base.hbs`)

The outer HTML shell that wraps all pages:

```handlebars
<!DOCTYPE html>
<html lang="en">
<head>
    {{> head headContext}}
</head>
<body>
    <div class="flex flex-col min-h-screen">
        {{> header}}
        <main class="flex-1">
            {{{body}}}
        </main>
        {{> footer}}
    </div>
</body>
</html>
```

**Key variables:**
- `{{> partialName}}` - Includes registered Handlebars partials
- `{{{body}}}` - Rendered layout content (triple braces = unescaped HTML)
- `headContext` - Scoped context passed to the head partial

---

### 2. Layout structure (inside themes)

Layouts define how specific content types are displayed. Layouts are stored inside theme directories at `public/themes/{themeName}/layouts/{layoutId}/`:

```
public/themes/sparksite/layouts/
├── page/
│   ├── layout.json          # Layout manifest
│   └── index.hbs            # Main layout template
├── blog-post/
│   ├── layout.json
│   ├── index.hbs
│   └── partials/
│       └── card.hbs         # Card display partial
├── list-view/
│   ├── layout.json
│   ├── index.hbs            # Main collection template
│   └── partials/
│       └── card.hbs         # Card display variant
├── grid-view/
│   ├── layout.json
│   └── index.hbs
└── hero-page/
    ├── layout.json
    └── index.hbs
```

**Important:** Layouts are not standalone; they are tightly coupled to their theme. When users switch themes, they switch to that theme's collection of layouts.

#### Layout manifest (`layout.json`)

Defines layout metadata, type, fields, and display variants:

```json
{
  "name": "List view",
  "version": "1.0.0",
  "description": "Displays a list of items from a collection.",
  "layoutType": "list",
  "files": [
    { "path": "layout.json", "type": "manifest" },
    { "path": "index.hbs", "type": "template" },
    { "path": "partials/card.hbs", "type": "partial" }
  ],
  "partials": [
    {
      "path": "partials/card.hbs",
      "name": "Card View",
      "description": "Compact cards with title, excerpt, and read more links",
      "isDefault": true
    }
  ],
  "schema": {
    "type": "object",
    "properties": {
      "listing_title": { "type": "string", "title": "Custom Page Title" }
    }
  },
  "image_presets": {
    "featured_image": "thumbnail"
  }
}
```

**Layout types:**
- `page` - Single-column standard pages (about, contact pages)
- `item` - Individual collection items (blog posts, portfolio pieces)
- `list` - Collection listing pages (blog archive, portfolio grid)

**Partials:**
- Named template variants for displaying collection items
- Enable different display modes (card view, full content, etc.)
- Registered as `{layoutId}/partials/{name}` in Handlebars (e.g., `blog-post/partials/card`)

#### Layout template (`index.hbs`)

The content template that receives the page context:

```handlebars
<article class="max-w-4xl mx-auto px-4 py-8">
    <h1>{{contentFile.frontmatter.title}}</h1>

    {{#if contentFile.frontmatter.featured_image}}
        <div class="mb-6">
            {{{image fieldname="featured_image" class="w-full" alt=contentFile.frontmatter.title}}}
        </div>
    {{/if}}

    {{{content}}}

    {{#if contentFile.frontmatter.layoutConfig}}
        {{{render_collection contentFile.frontmatter.layoutConfig}}}
    {{/if}}
</article>
```

**Available context:**
- `contentFile` - Parsed markdown file with frontmatter and content
- `siteData` - Full site manifest and configuration
- `collectionItems` - Items for collection layouts
- `manifest` - Site manifest data

---

## Content integration

### 1. Content files with frontmatter

Content files specify their layout via frontmatter:

```markdown
---
title: My Blog Post
layout: blog-post
date: '2025-01-15'
published: true
featured_image:
  serviceId: local
  src: assets/originals/image.jpg
  alt: Featured image
  width: 1200
  height: 800
---

This is my blog post content written in **Markdown**.
```

**Key fields:**
- `layout` - Specifies which layout to use (must match a layout directory name)
- `title`, `date`, `published` - Standard metadata
- Image fields (e.g., `featured_image`) - ImageRef objects for image handling

### 2. Site manifest configuration

The site's `manifest.json` specifies the active theme:

```json
{
  "siteId": "my-site-abc123",
  "title": "My Site",
  "theme": {
    "name": "docs",
    "config": {
      "color_background": "#f8f9fa",
      "color_text": "#212529",
      "font_headings": "Inter",
      "font_text": "Gentium Book Plus",
      "sidebar_width": "280px"
    }
  },
  "structure": [
    {
      "type": "page",
      "title": "Home",
      "path": "content/home.md",
      "slug": "home"
    }
  ],
  "collections": [
    {
      "name": "Blog",
      "contentPath": "content/blog/",
      "defaultItemLayout": "blog-post",
      "id": "blog"
    }
  ]
}
```

**Theme configuration flow:**
1. User selects theme in UI → saves to `manifest.theme.name`
2. User customizes appearance → saves to `manifest.theme.config`
3. Render service merges config with theme defaults from `theme.json`
4. Final config generates CSS variables in `<style>` tag

---

## Rendering pipeline

### Step 1: Template preparation (`asset.service.ts`)

**Location:** `src/core/services/renderer/asset.service.ts`

```typescript
export async function prepareRenderEnvironment(siteData: LocalSiteData): Promise<void> {
    registerCoreHelpers(siteData);      // Register Handlebars helpers
    await cacheAllTemplates(siteData);   // Pre-compile and register templates
}
```

**Template registration:**
1. Clears existing Handlebars partials
2. Gets active theme name from `siteData.manifest.theme.name`
3. Loads theme manifest (`themes/{themeName}/theme.json`)
4. Registers theme-level partials by name:
   - `head`, `header`, `footer`, `sidebar`
5. Gets layout IDs from theme manifest's `layouts` array
6. Loads each layout manifest from `themes/{themeName}/layouts/{layoutId}/layout.json`
7. Registers layout partials with namespace:
   - `blog-post/partials/card`
   - `list-view/partials/card`
8. Compiles all templates for reuse during rendering

**Handlebars helpers registered:**
- `image` - Renders image tags with service integration
- `markdown` - Converts markdown to HTML
- `render_collection` - Renders collection items
- `formatDate` - Date formatting
- `query` - Filter and query collections
- Many more (see `src/core/services/renderer/helpers/`)

### Step 2: Content resolution (`pageResolver.service.ts`)

Resolves URL slugs to content files and layouts:

```typescript
const resolution = await resolvePageContent(siteData, ['blog', 'my-post']);
// Returns:
{
  type: PageType.ContentPage,
  contentFile: { path: 'content/blog/my-post.md', frontmatter: {...}, content: '...' },
  layoutPath: 'blog-post',  // From frontmatter.layout
  pageTitle: 'My Post | Site Title'
}
```

### Step 3: Context assembly (`context.service.ts`)

**Location:** `src/core/services/renderer/context.service.ts`

Builds two context objects for rendering:

#### Page context
Passed to the layout template (`index.hbs`):

```typescript
const pageContext = await assemblePageContext(siteData, resolution, options, imageService);
// Contains:
{
  contentFile: { path, frontmatter, content, slug },
  siteData: { manifest, contentFiles, ... },
  collectionItems: [...],  // For collection layouts
  layoutManifest: { name, schema, files, ... },
  options: { isExport, siteRootPath, relativeAssetPath }
}
```

#### Base context
Passed to the theme's `base.hbs`:

```typescript
const baseContext = await assembleBaseContext(siteData, resolution, options, imageService, pageContext);
// Contains:
{
  manifest: { title, description, theme, ... },
  navLinks: [...],  // Generated navigation tree
  headContext: {
    pageTitle: 'Page Title | Site Title',
    canonicalUrl: 'https://example.com/page',
    styleOverrides: '<style>:root { --color-background: #fff; }</style>',
    faviconUrl: '/assets/favicon.png',
    logoUrl: '/assets/logo.png'
  },
  pageContext: { ... }  // Nested page context
}
```

### Step 4: Markdown processing (`render.service.ts`)

**Location:** `src/core/services/renderer/render.service.ts`

Processes markdown content with remark/rehype:

```typescript
const processor = remark()
  .use(remarkDirective)           // Support for ::collection_view directives
  .use(customImageHandler)        // Mark Sparktype assets for processing
  .use(remarkRehype)              // Convert to HTML
  .use(rehypeSlug)                // Add IDs to headings for TOC
  .use(rehypeStringify);          // Serialize to HTML string

const processedContent = await processor.process(markdownContent);
```

**Post-processing:**
1. Collection directives (`::collection_view`) → rendered collection HTML
2. Sparktype asset paths → blob URLs (preview) or relative paths (export)
3. External images → passed through unchanged

### Step 5: Template rendering

**Two-stage rendering process:**

#### Stage 1: Layout rendering
```typescript
const themeName = siteData.manifest.theme.name;
const layoutPath = `layouts/${resolution.layoutPath}/index.hbs`;
const bodyTemplateSource = await getThemeAssetContent(siteData, themeName, layoutPath);
const bodyTemplate = Handlebars.compile(bodyTemplateSource);
const bodyHtml = bodyTemplate(pageContext);
```

Produces the main content HTML (article, collection listing, etc.) from the layout template inside the theme.

#### Stage 2: Theme rendering
```typescript
const baseTemplateSource = await getThemeAssetContent(siteData, themeName, 'base.hbs');
const baseTemplate = Handlebars.compile(baseTemplateSource);
const finalHtml = baseTemplate({ ...baseContext, body: new Handlebars.SafeString(bodyHtml) });
```

Wraps the layout HTML in the full page shell (header, footer, navigation) using the theme's base template.

**Final output:**
Complete HTML page ready for browser display or file export.

---

## Build process

### Overview (`siteBuilder.service.ts`)

**Location:** `src/core/services/siteBuilder.service.ts`

Orchestrates the complete static site build:

```typescript
export async function buildSiteBundle(siteData: LocalSiteData): Promise<SiteBundle> {
    const bundle: SiteBundle = {};

    // 1. Synchronize theme config
    const { initialConfig: finalMergedConfig } = await getMergedThemeDataForForm(
        siteData.manifest.theme.name,
        siteData.manifest.theme.config
    );
    const synchronizedSiteData = { ...siteData, manifest: { ...siteData.manifest, theme: { ...finalMergedConfig } } };

    // 2. Generate all HTML pages
    const htmlPages = await generateHtmlPages(synchronizedSiteData);
    Object.assign(bundle, htmlPages);

    // 3. Bundle source files (content, manifest, data)
    await bundleSourceFiles(bundle, synchronizedSiteData);

    // 4. Bundle assets (images, themes, layouts, CSS)
    await bundleAllAssets(bundle, synchronizedSiteData);

    // 5. Generate metadata (RSS, sitemap)
    generateMetadataFiles(bundle, synchronizedSiteData);

    return bundle;  // In-memory representation of complete site
}
```

### HTML page generation (`page.builder.ts`)

**Location:** `src/core/services/builder/page.builder.ts`

Generates static HTML for all content:

```typescript
export async function generateHtmlPages(siteData: LocalSiteData): Promise<Record<string, string>> {
    const htmlPages: Record<string, string> = {};

    // Step 1: Generate pages from site structure
    const allStructureNodes = flattenStructure(manifest.structure);
    for (const node of allStructureNodes) {
        const slugArray = node.slug.split('/');
        const resolution = await resolvePageContent(siteData, slugArray);
        const outputPath = generateExportUrl(node, manifest, undefined, siteData, undefined, true);
        // e.g., 'about-us/index.html', 'blog/index.html'

        const finalHtml = await render(siteData, resolution, {
            siteRootPath: '/',
            isExport: true,
            relativeAssetPath: '../'.repeat((outputPath.match(/\//g) || []).length)
        });

        htmlPages[outputPath] = finalHtml;
    }

    // Step 2: Generate pages for collection items
    const collectionItems = manifest.collectionItems || [];
    for (const itemRef of collectionItems) {
        const outputPath = generateExportUrl(itemRef, manifest, undefined, siteData, undefined, true);
        // e.g., 'blog/my-post/index.html'

        const finalHtml = await render(siteData, resolution, { ... });
        htmlPages[outputPath] = finalHtml;
    }

    return htmlPages;
}
```

**Output examples:**
- `index.html` - Homepage
- `about/index.html` - About page
- `blog/index.html` - Blog listing page
- `blog/my-first-post/index.html` - Individual blog post
- `blog/another-post/index.html` - Another blog post

### Asset bundling (`asset.builder.ts`)

**Location:** `src/core/services/builder/asset.builder.ts`

Copies all required assets to the bundle:

```typescript
export async function bundleAllAssets(bundle: SiteBundle, siteData: LocalSiteData): Promise<void> {
    // 1. Bundle main CSS (Tailwind output)
    const response = await fetch('/styles.css');
    bundle['_site/assets/css/styles.css'] = await response.text();

    // 2. Cleanup orphaned images
    await cleanupOrphanedImages(siteData);

    // 3. Bundle referenced images
    const allImageRefs = findAllImageRefs(siteData);
    const imageService = getActiveImageService(siteData.manifest);
    const assetsToBundle = await imageService.getExportableAssets(siteData.siteId, allImageRefs);
    for (const asset of assetsToBundle) {
        bundle[asset.path] = asset.data;
        // e.g., '_site/assets/originals/123-image.jpg'
        // e.g., '_site/assets/derivatives/123-image-800x600.jpg'
    }

    // 4. Bundle theme files (including all layouts)
    const themeName = siteData.manifest.theme.name;
    await bundleThemeFiles(bundle, siteData, themeName);
    // Copies:
    //   _site/themes/{themeName}/base.hbs
    //   _site/themes/{themeName}/partials/head.hbs
    //   _site/themes/{themeName}/styles.css
    //   _site/themes/{themeName}/layouts/page/layout.json
    //   _site/themes/{themeName}/layouts/page/index.hbs
    //   _site/themes/{themeName}/layouts/blog-post/layout.json
    //   _site/themes/{themeName}/layouts/blog-post/index.hbs
    //   ... (all layouts defined in theme manifest)

    // 6. Generate media.json manifest
    await generateMediaDataFile(bundle, siteData);
}
```

**Bundled assets:**
- `_site/assets/css/styles.css` - Main stylesheet
- `_site/assets/originals/` - Original uploaded images
- `_site/assets/derivatives/` - Generated image derivatives
- `_site/themes/{themeName}/` - Complete theme directory (including all layouts)
- `_site/data/media.json` - Image metadata manifest

---

## Published site structure

The final exported site has this structure:

```
site-export/
├── index.html                          # Homepage
├── about/
│   └── index.html                      # About page
├── blog/
│   ├── index.html                      # Blog listing page
│   ├── first-post/
│   │   └── index.html                  # Individual blog post
│   └── second-post/
│       └── index.html
├── assets/
│   ├── css/
│   │   └── styles.css                  # Main stylesheet
│   ├── originals/                      # Original images
│   │   ├── 123-photo.jpg
│   │   └── 456-banner.png
│   └── derivatives/                    # Generated image sizes
│       ├── 123-photo-800x600.jpg
│       └── 456-banner-1200x400.png
├── _site/                              # Source files (for re-import)
│   ├── manifest.json                   # Site configuration
│   ├── content/                        # Markdown source files
│   │   ├── about.md
│   │   ├── blog.md
│   │   └── blog/
│   │       ├── first-post.md
│   │       └── second-post.md
│   ├── data/
│   │   └── media.json                  # Image metadata
│   └── themes/
│       └── sparksite/
│           ├── theme.json
│           ├── base.hbs
│           ├── styles.css
│           ├── variables.css
│           ├── partials/
│           │   ├── head.hbs
│           │   ├── header.hbs
│           │   └── footer.hbs
│           └── layouts/                # Layouts stored inside theme
│               ├── page/
│               │   ├── layout.json
│               │   └── index.hbs
│               └── blog-post/
│                   ├── layout.json
│                   ├── index.hbs
│                   └── partials/
│                       └── card.hbs
├── rss.xml                             # RSS feed
└── sitemap.xml                         # Sitemap
```

### File organisation

**HTML files:**
- Each content item gets its own directory with `index.html`
- Enables clean URLs: `/blog/first-post/` instead of `/blog/first-post.html`
- Homepage is at root: `index.html`

**Asset paths:**
- Relative paths from each HTML file to assets
- `index.html` → `assets/css/styles.css`
- `blog/post/index.html` → `../../assets/css/styles.css`

**Source preservation (`_site/`):**
- Complete source files bundled for portability
- Enables site import/export workflow
- Users can download and re-import sites elsewhere

---

## Theme customisation flow

### User perspective

1. **Select theme:**
   - User chooses theme from dropdown (e.g., "Sparkdocs")
   - Saves to `manifest.theme.name = "docs"`

2. **Customise appearance:**
   - UI presents form based on `theme.json` → `appearanceSchema`
   - User adjusts colours, fonts, spacing
   - Saves to `manifest.theme.config`:
     ```json
     {
       "color_background": "#f8f9fa",
       "color_text": "#212529",
       "font_headings": "Inter"
     }
     ```

3. **Configure theme data:**
   - UI presents additional fields from `themeDataSchema`
   - User adds footer content, social links, etc.
   - Saves to `manifest.themeData` (if theme uses it)

### Technical flow

**Configuration merge (`theme.service.ts`):**

```typescript
export const getMergedThemeDataForForm = async (
  themeName: string,
  savedConfig: ThemeConfig['config'] = {},
  currentThemeName?: string
): Promise<{ schema: RJSFSchema | null; initialConfig: ThemeConfig['config'] }> => {
  const themeData = await getThemeData(themeName);
  const schema = themeData?.appearanceSchema;
  const defaults = extractDefaultsFromSchema(schema);

  const isThemeChange = currentThemeName && currentThemeName !== themeName;
  const mergedConfig = isThemeChange
    ? fieldByFieldMerge(defaults, savedConfig)  // Preserve compatible settings
    : { ...defaults, ...savedConfig };           // Keep all user settings

  return { schema, initialConfig: mergedConfig };
};
```

**CSS variable generation (`asset.service.ts`):**

```typescript
export function generateStyleOverrides(themeConfig: Record<string, string | number | boolean>): string {
  const variables = Object.entries(themeConfig)
    .map(([key, value]) => value ? `  --${key.replace(/_/g, '-')}: ${value};` : null)
    .filter(Boolean)
    .join('\n');

  return `<style id="signum-style-overrides">\n:root {\n${variables}\n}\n</style>`;
}
```

**Rendered output:**

```html
<style id="signum-style-overrides">
:root {
  --color-background: #f8f9fa;
  --color-text: #212529;
  --color-headings: #000000;
  --font-headings: Inter;
  --sidebar-width: 280px;
}
</style>
```

These CSS variables are then used in theme templates and stylesheets.

---

## Complete rendering example

### Input files

**Content file:** `content/blog/hello-world.md`
```markdown
---
title: Hello World
layout: blog-post
date: '2025-01-15'
author: John Doe
featured_image:
  serviceId: local
  src: assets/originals/123-photo.jpg
  alt: Featured photo
---

Welcome to my **first blog post**!
```

**Manifest:** `manifest.json`
```json
{
  "theme": { "name": "sparksite", "config": { "color_primary": "#0d6efd" } }
}
```

### Processing steps

1. **Resolution:**
   - URL: `/blog/hello-world`
   - Resolves to: `content/blog/hello-world.md`
   - Layout: `blog-post` (from frontmatter)

2. **Context assembly:**
   ```javascript
   pageContext = {
     contentFile: {
       frontmatter: { title: 'Hello World', layout: 'blog-post', ... },
       content: 'Welcome to my **first blog post**!',
       slug: 'hello-world'
     }
   }
   ```

3. **Markdown processing:**
   ```
   'Welcome to my **first blog post**!'
   → '<p>Welcome to my <strong>first blog post</strong>!</p>'
   ```

4. **Layout rendering** (`layouts/blog-post/index.hbs`):
   ```html
   <article class="max-w-4xl mx-auto">
       <h1>Hello World</h1>
       <div class="mb-6">
           <img src="assets/originals/123-photo.jpg" alt="Featured photo" />
       </div>
       <p>Welcome to my <strong>first blog post</strong>!</p>
   </article>
   ```

5. **Theme rendering** (`themes/sparksite/base.hbs`):
   ```html
   <!DOCTYPE html>
   <html lang="en">
   <head>
       <title>Hello World | My Site</title>
       <style>:root { --color-primary: #0d6efd; }</style>
   </head>
   <body>
       <header>...</header>
       <main>
           <article class="max-w-4xl mx-auto">
               <h1>Hello World</h1>
               ...
           </article>
       </main>
       <footer>...</footer>
   </body>
   </html>
   ```

### Export output

**File:** `blog/hello-world/index.html`
```html
<!DOCTYPE html>
<html lang="en">
<head>
    <title>Hello World | My Site</title>
    <link rel="stylesheet" href="../../assets/css/styles.css">
    <style>:root { --color-primary: #0d6efd; }</style>
</head>
<body>
    <header>...</header>
    <main>
        <article class="max-w-4xl mx-auto">
            <h1>Hello World</h1>
            <img src="../../assets/derivatives/123-photo-800x600.jpg" alt="Featured photo" />
            <p>Welcome to my <strong>first blog post</strong>!</p>
        </article>
    </main>
    <footer>...</footer>
</body>
</html>
```

**Note:** Relative paths adjusted for depth (`../../`), image converted to derivative.

---

## Key service files

### Rendering pipeline
- `src/core/services/renderer/render.service.ts` - Main rendering orchestration
- `src/core/services/renderer/asset.service.ts` - Template registration and caching
- `src/core/services/renderer/context.service.ts` - Context assembly for templates
- `src/core/services/renderer/helpers/` - Handlebars helper functions

### Builder services
- `src/core/services/siteBuilder.service.ts` - Main build orchestration
- `src/core/services/builder/page.builder.ts` - HTML page generation
- `src/core/services/builder/asset.builder.ts` - Asset bundling
- `src/core/services/builder/source.builder.ts` - Source file bundling
- `src/core/services/builder/metadata.builder.ts` - RSS/sitemap generation

### Configuration
- `src/core/services/config/theme.service.ts` - Theme config merging
- `src/core/services/config/configHelpers.service.ts` - Asset loading utilities
- `src/core/services/pageResolver.service.ts` - URL to content resolution

### Utilities
- `src/core/services/urlUtils.service.ts` - URL generation for pages/items
- `src/core/services/relativePaths.service.ts` - Relative path calculation
- `src/core/services/navigationStructure.service.ts` - Navigation tree generation

---

## Summary

The Sparktype theme system provides a flexible, template-based approach to static site generation:

1. **Themes** provide the global page structure, branding, and all available layouts
2. **Layouts** are stored inside themes and define how specific content types are displayed
3. **Content files** specify their layout via frontmatter (must be available in the active theme)
4. **Handlebars templates** are compiled and rendered with rich context data
5. **Build process** generates complete static sites with proper relative paths
6. **Exported sites** are fully portable with source files included

The system's architecture tightly couples layouts to themes, meaning when users switch themes they also switch to that theme's collection of layouts. This ensures visual consistency and allows theme authors to provide purpose-built layouts that match their theme's design system.

---

## Card: figure

The image, video and embed cards share one wrapper directive, `:::figure`. A
media item with a default width, no caption and no link is stored as a plain
line (`![alt](src)` or `<video …>`), so existing content is unchanged. Anything
else is wrapped:

```markdown
:::figure{width="wide" href="https://example.com"}
![Alt text](assets/images/hero.jpg)
A plain-text caption
:::
```

The renderer emits a `<figure>` containing the media element and an optional
`<figcaption>`. Links are wrapped in an `<a>` around the image only when the
`href` uses http, https, mailto or a site-relative path; `javascript:` and
`data:` links are stripped.

Classes emitted (prefix `sparktype-`):

| Class | Applied when |
|-------|--------------|
| `sparktype-figure` | Always, on the wrapper `<figure>`. |
| `sparktype-figure--wide` | `width="wide"`. |
| `sparktype-figure--full` | `width="full"`. |
| (none) | `width="regular"` (the default). |

Elements inside: `<img>` or `<video>` or `<iframe>`, optionally wrapped in `<a>`,
then `<figcaption>` when a caption is present. With no theme CSS a figure still
reads as an image (or video) followed by its caption; themes may restyle the
widths and caption but must keep the classes above.

### Card: video and embed

Video and embed cards use the same `:::figure` wrapper and classes as the image
card (see above). A video with a default width, no caption and no link is
stored as a plain `<video …>` element; an embed with the same defaults stays a
plain `<iframe …>`. A captioned or resized video or embed is wrapped:

```markdown
:::figure{width="wide"}
<video src="assets/video/demo.mp4" controls preload="metadata"></video>
A clip
:::
```

Looping videos carry both `loop` and `data-sparktype-loop="true"` on the
`<video>` element; the data attribute is what the editor reads back, and `loop`
is what the browser plays. There are no extra video-specific classes beyond the
`sparktype-figure*` ones; the theme block `sparktype-video` only shapes the
`<video>` element (aspect ratio and background).
## Card: gallery

A gallery holds one to nine images (`GALLERY_MAX_IMAGES = 9`) laid out in rows of at most
three (`GALLERY_MAX_PER_ROW = 3`). Rows are computed from the image count at render time, so
seven images render as three rows of 3, 3 and 1.

Markdown source:

```markdown
:::gallery
![One](assets/originals/one.jpg "First photo")
![Two](assets/originals/two.png)
![Three](assets/originals/three.webp "Third photo")
An optional shared caption
:::
```

Each image's markdown title is its per-image caption. The optional trailing line is the gallery
caption. A gallery with no images emits nothing.

A gallery takes the same `width` tokens as a figure: `regular` (the default, omitted from the
stored directive), `wide` or `full`. `:::gallery{width="wide"}` breaks the gallery out of the
text column, and `full` reaches both window edges.

Rendered HTML:

```html
<div class="sparktype-gallery sparktype-gallery--wide">
  <div class="sparktype-gallery-row">
    <img src="…" alt="One" title="First photo">
    <img src="…" alt="Two">
    <img src="…" alt="Three" title="Third photo">
  </div>
  <p class="sparktype-gallery__caption">An optional shared caption</p>
</div>
```

Classes a theme can style:

| Class | Element | Purpose |
|-------|---------|---------|
| `sparktype-gallery` | `div` | The gallery block |
| `sparktype-gallery--wide` | `div` | `width="wide"`. |
| `sparktype-gallery--full` | `div` | `width="full"`; edge to edge of the window. |
| `sparktype-gallery-row` | `div` | One row of images |
| `sparktype-gallery__caption` | `p` | The shared gallery caption |

Images inside a row are plain `<img>` elements. Without CSS the gallery degrades to a stack of
readable images. Use the theme's own spacing, border and muted-text tokens; do not add inline
styles or colour values in the renderer.
## Card: callout

A highlighted note with an optional emoji and one paragraph of inline text. Stored as a
`remark-directive` container:

```markdown
:::callout{color="blue" emoji="💡"}
Body text, inline markdown only.
:::
```

Both attributes are optional. `color` defaults to `green` and is omitted when default. `emoji`
defaults to 💡 and is omitted when default; `emoji="none"` stores "no emoji". Themes must not
be given hex values in content: the colour is a palette name, and the theme and site palette
map it to CSS.

Class contract (no inline `style` is emitted):

| Class | Meaning |
|-------|---------|
| `.sparktype-callout` | The coloured box. |
| `.sparktype-color--<name>` | Background, text and border token for the box. |
| `.sparktype-callout__emoji` | The optional emoji, a decorative `span`. |
| `.sparktype-callout__body` | Wrapper around the callout's paragraph. |

The build emits one rule per resolved palette entry into the page's
`signum-style-overrides` block:

```css
.sparktype-color--blue {
  --sparktype-bg: #e8f1fd;
  --sparktype-fg: #123a63;
  --sparktype-border: #b6d4f5;
}
```

The resolved palette is the active theme's `palette` from `theme.json` merged with the site's
entries in `manifest.theme.palette`. A theme without a `palette` falls back to the built-in
nine (white, grey, blue, green, yellow, red, pink, purple, accent). The callout reads
`var(--sparktype-bg, #f3f4f6)`, `var(--sparktype-fg, inherit)` and
`var(--sparktype-border, transparent)`, so a name with no rule keeps the default styling.
With no CSS at all the callout is still a readable block of text.

## Card: cta

A call-to-action panel with body paragraphs, an optional image, and one button. Stored as a
`remark-directive` container:

```markdown
:::cta{layout="minimal" align="center" color="grey" button="Get started" href="/signup" target="_blank"}
Body text, one or more paragraphs.
:::
```

Every attribute is optional. Defaults are omitted from the stored directive: `layout` is
`immersive` (the other value is `minimal`), `align` is `left` (or `center`), `color` is `grey`
(a palette name), `button` and `href` are empty, `target` is the same tab (`_blank` asks for a
new tab), `buttoncolor` is `accent` (or `dark` / `light`) and `image` is empty.

`href` accepts `http`, `https`, `mailto` or a relative/site path. `javascript:` and `data:`
URLs are rejected in the editor and stripped when rendering; the button then renders as a
non-link element. A `_blank` target always renders `rel="noopener noreferrer"`.

Class contract (no inline `style` is emitted):

| Class | Meaning |
|-------|---------|
| `.sparktype-cta` | The panel. |
| `.sparktype-cta--minimal`, `--immersive` | Layout: minimal drops the panel background and padding. |
| `.sparktype-cta--align-left`, `--align-center` | Content alignment. |
| `.sparktype-color--<name>` | Background and text token, using the same generic palette rule as the callout. |
| `.sparktype-cta__image` | Optional image above the body. |
| `.sparktype-cta__body` | Wrapper around the body paragraphs. |
| `.sparktype-cta__button` | The button; `.sparktype-cta__button--accent`, `--dark`, `--light` set its colours. |

The CTA reads `var(--sparktype-bg, #f3f4f6)` and `var(--sparktype-fg, inherit)`, so restyling a
palette entry also restyles the matching CTA background. An unknown name has no rule and keeps
the default styling. With no CSS the CTA is still readable text plus a link.

## Card: columns

A grid of one to twelve equal columns. Stored as nested `remark-directive` containers: a
`::::columns` block (four colons) holding one `:::column` per column.

```markdown
::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}
:::column
First column content, any blocks except another columns card.
:::
:::column
Second column.
:::
::::
```

Every attribute is optional and defaults are omitted from the stored directive:

- `count` is 1 to 12, default 3.
- `mobile`, `tablet` are 1 to 12, clamped to `count`. Defaults are 1 on mobile and 2 on
  tablet (also clamped); the wide count is `count`.
- `gap`, `padding` and `margin` are spacing tokens: `none` 0, `sm` 0.5rem, `md` 1rem,
  `lg` 2rem, `xl` 4rem. Defaults: gap `md`, padding `none`, margin `md`. Margin is the space
  above and below the block; padding is on all sides inside it.
- `bg` is a palette colour name (see the `sparktype-color--<name>` rule) or absent.
- `width` is `regular` (default, omitted), `wide` or `full`, the same tokens as a figure.

On narrow viewports (about 900px and below) `wide` equals the text column, because the article
already fills the viewport there.

The `:::column` children are authoritative: the number of `:::column` directives decides how
many columns render, whatever `count` says. Content past the twelfth column is merged into the
twelfth. Blocks written directly inside `::::columns` (before, between or after the columns) are
appended to the last column rather than dropped. Legacy `<column_group>` pages keep rendering
through the old path until they are saved from the editor.

Rendered HTML:

```html
<div class="sparktype-columns sparktype-columns--cols-6 sparktype-columns--tablet-3
            sparktype-columns--mobile-2 sparktype-columns--gap-lg sparktype-columns--padding-md
            sparktype-columns--margin-md sparktype-color--blue sparktype-columns--wide">
  <div class="sparktype-column">…</div>
  <div class="sparktype-column">…</div>
  …
</div>
```

A `width="full"` block adds one wrapper, so the coloured band spans the window while its
content stays at the wide measure:

```html
<div class="sparktype-columns … sparktype-columns--full">
  <div class="sparktype-columns__inner">
    <div class="sparktype-column">…</div>
    …
  </div>
</div>
```

Class contract (no inline `style` is emitted):

| Class | Meaning |
|-------|---------|
| `.sparktype-columns` | The grid. |
| `.sparktype-columns--cols-<n>` | Wide count, applies from 1024px. Always emitted. |
| `.sparktype-columns--tablet-<n>` | Tablet count, applies from 768px. Always emitted. |
| `.sparktype-columns--mobile-<n>` | Mobile count, the base. Always emitted. |
| `.sparktype-columns--gap-<token>` | Grid gap: `none`, `sm`, `md`, `lg`, `xl`. |
| `.sparktype-columns--padding-<token>` | Padding on all sides; sets `--pad` for the full-width gutter. |
| `.sparktype-columns--margin-<token>` | Space above and below. |
| `.sparktype-color--<name>` | Background palette colour. |
| `.sparktype-columns--wide` | `width="wide"`. |
| `.sparktype-columns--full` | `width="full"`; edge to edge of the window. |
| `.sparktype-columns__inner` | Only for `full`: spans the band, keeps content at the wide measure. |
| `.sparktype-column` | One column; always a direct child of the grid. |

On a `width="full"` band the horizontal gutter is
`calc(var(--pad, 0px) + max(1rem, calc(50vw - 32rem)))`, so the padding token is added to the
band's minimum gutter and the content still stays inside the wide measure. The padding token
classes set `--pad`, which the full-width rule reads.

A theme maps the three count classes onto CSS variables and declares the grid itself:

```css
.sparktype-columns { display: grid; grid-template-columns: repeat(var(--cols, 1), minmax(0, 1fr)); gap: var(--gap, 1rem); }
.sparktype-columns--mobile-1 { --cols: 1; }        /* base */
.sparktype-columns--tablet-1 { --cols: 1; }        /* inside @media (min-width: 768px) */
.sparktype-columns--cols-1    { --cols: 1; }        /* inside @media (min-width: 1024px) */
```

The theme emits the mobile rules, the tablet rules inside `@media (min-width: 768px)` and the
wide rules inside `@media (min-width: 1024px)`, one per count from 1 to 12. Because the wide
block comes last, the cascade picks mobile, then tablet, then wide.

### Columns colour variables

A background colour is a class only. The site's style-overrides block emits one rule per
resolved palette colour:

```css
.sparktype-color--blue { --sparktype-bg: #e8f1fd; --sparktype-fg: #123a63; --sparktype-border: #b6d4f5; }
```

The theme's colour rule is generic and reads the two variables it needs:

```css
.sparktype-columns[class*="sparktype-color--"] {
  background-color: var(--sparktype-bg, transparent);
  color: var(--sparktype-fg, inherit);
}
```

Columns use the background and text colour and ignore `--sparktype-border`; cards inside a
column keep their own colours. An unknown colour name has no rule, so the block renders with
default styling rather than failing. Themes do not need to list the colour names: custom
colours work through the generic selector.
