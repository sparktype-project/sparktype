#!/usr/bin/env node
// Generates a synthetic Sparktype backup ZIP for build benchmarks.
//
//   npm run bench:fixture -- --size m
//   npm run bench:fixture -- --pages 1000 --items 1000 --images 500 --out bench/fixtures/custom.zip
//
// The archive follows src/core/services/backup/backupFormat.ts so the app imports it like any backup.
// Content is deliberately plain: default theme (sparksite), page layout, one blog collection.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import sharp from 'sharp';

export const SIZES = {
  s: { pages: 100, items: 100, images: 50 },
  m: { pages: 1000, items: 1000, images: 500 },
  l: { pages: 3000, items: 3000, images: 1500 },
};

const IMAGE_WIDTH = 2400;
const IMAGE_HEIGHT = 1600;
const BASE_PHOTOS = 6;
const ITEMS_PER_PAGE = 20;
const PAGES_PER_SECTION = 50;

/** Deterministic PRNG so every run of a size produces the same site. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  'static site generator browser content page collection image layout theme build export publish markdown template render cache storage editor draft schedule menu link heading paragraph quote list table gallery card'.split(
    ' ',
  );

function sentence(rand, min = 6, max = 16) {
  const n = min + Math.floor(rand() * (max - min));
  const words = Array.from({ length: n }, () => WORDS[Math.floor(rand() * WORDS.length)]);
  words[0] = words[0][0].toUpperCase() + words[0].slice(1);
  return `${words.join(' ')}.`;
}

function paragraph(rand) {
  return Array.from({ length: 3 + Math.floor(rand() * 4) }, () => sentence(rand)).join(' ');
}

function body(rand, imageSrc) {
  const parts = [`## ${sentence(rand, 2, 5)}`, paragraph(rand), paragraph(rand)];
  if (imageSrc) parts.push(`![${sentence(rand, 2, 4)}](${imageSrc})`);
  parts.push(`### ${sentence(rand, 2, 5)}`, paragraph(rand), `- ${sentence(rand)}\n- ${sentence(rand)}\n- ${sentence(rand)}`, paragraph(rand));
  return parts.join('\n\n');
}

function yamlString(value) {
  return JSON.stringify(value);
}

function imageRefYaml(key, src, alt) {
  return [
    `${key}:`,
    `  serviceId: local`,
    `  src: ${yamlString(src)}`,
    `  alt: ${yamlString(alt)}`,
    `  width: ${IMAGE_WIDTH}`,
    `  height: ${IMAGE_HEIGHT}`,
  ].join('\n');
}

function markdownFile(frontmatterLines, content) {
  return `---\n${frontmatterLines.join('\n')}\n---\n\n${content}\n`;
}

/**
 * Photo-like base images: low-frequency colour fields plus per-pixel noise, so they encode to a
 * realistic 1-2 MB rather than collapsing to a few KB like a flat colour would. Generating noise is
 * the slow part, so a handful of bases are built once and each photo varies one by hue and brightness.
 */
const baseCache = new Map();
function baseRaw(index) {
  if (baseCache.has(index)) return baseCache.get(index);
  const rand = mulberry32(index + 1);
  const width = IMAGE_WIDTH;
  const height = IMAGE_HEIGHT;
  const raw = Buffer.alloc(width * height * 3);
  const phase = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const freq = [0.002 + rand() * 0.004, 0.002 + rand() * 0.004];
  let o = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const base = Math.sin(x * freq[0] + phase[0]) + Math.cos(y * freq[1] + phase[1]);
      for (let c = 0; c < 3; c += 1) {
        const v = 128 + 70 * Math.sin(base + phase[c]) + (rand() - 0.5) * 60;
        raw[o++] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  baseCache.set(index, raw);
  return raw;
}

async function makePhoto(index) {
  const raw = baseRaw(index % BASE_PHOTOS);
  return sharp(raw, { raw: { width: IMAGE_WIDTH, height: IMAGE_HEIGHT, channels: 3 } })
    .modulate({ hue: (index * 37) % 360, brightness: 0.85 + ((index * 7) % 30) / 100 })
    .jpeg({ quality: 82 })
    .toBuffer();
}

export async function buildFixture({ pages, items, images, name = 'custom' }) {
  const rand = mulberry32(42);
  const siteId = `bench-${name}`;
  const zip = new JSZip();
  const root = zip.folder('_site');

  const imageName = (i) => `photo-${String(i).padStart(4, '0')}.jpg`;
  const imageSrc = (i) => `assets/originals/${imageName(i)}`;
  const pickImage = (n) => (images > 0 ? n % images : -1);

  const structure = [];
  const media = {};
  const markImageUse = (i, file) => {
    if (i < 0) return;
    const entry = (media[imageSrc(i)] ??= {
      referencedIn: [],
      metadata: { width: IMAGE_WIDTH, height: IMAGE_HEIGHT, sizeBytes: 0, alt: `Photo ${i}` },
    });
    entry.referencedIn.push(file);
  };

  // Homepage
  const homeImage = pickImage(0);
  root.file(
    'content/home.md',
    markdownFile(
      ['title: "Home"', 'layout: page', 'homepage: true', ...(homeImage >= 0 ? [imageRefYaml('banner_image', imageSrc(homeImage), 'Home banner')] : [])],
      body(rand, null),
    ),
  );
  markImageUse(homeImage, 'content/home.md');
  structure.push({ type: 'page', title: 'Home', path: 'content/home.md', slug: 'home' });

  // Blog listing page for the collection
  root.file(
    'content/blog.md',
    markdownFile(
      [
        'title: "Blog"',
        'layout: list-view',
        'layoutConfig:',
        '  collectionId: blog',
        '  layout: blog-post',
        '  displayType: card',
        '  sortBy: date',
        '  sortOrder: desc',
        '  pagination:',
        '    enabled: true',
        `    itemsPerPage: ${ITEMS_PER_PAGE}`,
      ],
      'All posts.',
    ),
  );
  structure.push({ type: 'page', title: 'Blog', path: 'content/blog.md', slug: 'blog' });

  // Regular pages, grouped into sections so the tree has some depth.
  const sectionCount = Math.max(1, Math.ceil(pages / PAGES_PER_SECTION));
  let imageCursor = 1;
  let pageNumber = 0;
  for (let s = 1; s <= sectionCount && pageNumber < pages; s += 1) {
    const sectionSlug = `section-${s}`;
    const sectionPath = `content/${sectionSlug}.md`;
    root.file(sectionPath, markdownFile([`title: "Section ${s}"`, 'layout: page'], body(rand, null)));
    const children = [];
    for (let p = 0; p < PAGES_PER_SECTION && pageNumber < pages; p += 1) {
      pageNumber += 1;
      const slug = `page-${pageNumber}`;
      const pagePath = `content/${sectionSlug}/${slug}.md`;
      const img = pickImage(imageCursor++);
      root.file(
        pagePath,
        markdownFile(
          [`title: "Page ${pageNumber}: ${sentence(rand, 2, 4).replace(/\./g, '')}"`, 'layout: page', ...(img >= 0 ? [imageRefYaml('featured_image', imageSrc(img), `Photo ${img}`)] : [])],
          body(rand, img >= 0 ? imageSrc(pickImage(imageCursor++)) : null),
        ),
      );
      markImageUse(img, pagePath);
      children.push({ type: 'page', title: `Page ${pageNumber}`, path: pagePath, slug: `${sectionSlug}/${slug}` });
    }
    structure.push({ type: 'page', title: `Section ${s}`, path: sectionPath, slug: sectionSlug, children });
  }

  // Collection items
  const collectionItems = [];
  for (let i = 1; i <= items; i += 1) {
    const slug = `post-${i}`;
    const itemPath = `content/blog/${slug}.md`;
    const title = `Post ${i}: ${sentence(rand, 2, 5).replace(/\./g, '')}`;
    const img = pickImage(imageCursor++);
    const date = new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    root.file(
      itemPath,
      markdownFile(
        [`title: ${yamlString(title)}`, 'layout: blog-post', `date: ${date}`, ...(img >= 0 ? [imageRefYaml('featured_image', imageSrc(img), `Photo ${img}`)] : [])],
        body(rand, null),
      ),
    );
    markImageUse(img, itemPath);
    collectionItems.push({ collectionId: 'blog', slug, path: itemPath, title, url: '' });
  }

  // Originals. Images no page references still ship in a backup, so register any leftovers too.
  const photoCount = images;
  for (let i = 0; i < photoCount; i += 1) {
    const buffer = await makePhoto(i);
    root.file(`assets/originals/${imageName(i)}`, buffer, { compression: 'STORE' });
    const entry = (media[imageSrc(i)] ??= { referencedIn: [], metadata: { width: IMAGE_WIDTH, height: IMAGE_HEIGHT, alt: `Photo ${i}` } });
    entry.metadata.sizeBytes = buffer.length;
    if (i % 25 === 0) process.stdout.write(`\r  images ${i + 1}/${photoCount}`);
  }
  if (photoCount > 0) process.stdout.write(`\r  images ${photoCount}/${photoCount}\n`);

  root.file('data/media.json', JSON.stringify({ version: 1, providerId: 'local', imageService: 'local', images: media }, null, 2));
  root.file('secrets.json', '{}');
  root.file(
    'manifest.json',
    JSON.stringify(
      {
        siteId,
        generatorVersion: '1.0.0',
        title: `Benchmark site (${name})`,
        description: 'Synthetic site for build benchmarks.',
        baseUrl: 'https://bench.example.com',
        theme: { name: 'sparksite', config: {} },
        structure,
        collections: [{ id: 'blog', name: 'Blog', contentPath: 'content/blog', defaultItemLayout: 'blog-post' }],
        collectionItems,
        dataFiles: [{ path: 'data/media.json', type: 'media', version: 1 }],
        settings: { imageService: 'local' },
      },
      null,
      2,
    ),
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 1 } });
}

async function main() {
  const { values } = parseArgs({
    options: {
      size: { type: 'string' },
      pages: { type: 'string' },
      items: { type: 'string' },
      images: { type: 'string' },
      out: { type: 'string' },
      name: { type: 'string' },
    },
  });

  const preset = values.size ? SIZES[values.size.toLowerCase()] : undefined;
  if (values.size && !preset) throw new Error(`Unknown --size "${values.size}". Use s, m or l.`);
  const config = {
    pages: Number(values.pages ?? preset?.pages ?? SIZES.s.pages),
    items: Number(values.items ?? preset?.items ?? SIZES.s.items),
    images: Number(values.images ?? preset?.images ?? SIZES.s.images),
  };
  const name = values.name ?? values.size?.toLowerCase() ?? 'custom';
  const out = values.out ?? path.join('bench', 'fixtures', `${name}.zip`);

  console.log(`Generating "${name}": ${config.pages} pages, ${config.items} collection items, ${config.images} images`);
  const started = Date.now();
  const buffer = await buildFixture({ ...config, name });
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, buffer);
  console.log(`Wrote ${out} (${(buffer.length / 1024 / 1024).toFixed(1)} MB) in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
