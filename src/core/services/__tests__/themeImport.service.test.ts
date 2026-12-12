import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_CONFIG } from '@/config/editorConfig';
import { buildZipFile, MINIMAL_THEME, type ZipEntries } from '@/test/support/zipFixtures';

const { saveCustomThemeBundleMock } = vi.hoisted(() => ({ saveCustomThemeBundleMock: vi.fn() }));
vi.mock('../assetStorage.service', () => ({ saveCustomThemeBundle: saveCustomThemeBundleMock }));
vi.mock('../themeValidation.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../themeValidation.service')>();
  // Marks what it changed, so a test can tell the saved CSS is the sanitised CSS.
  return { ...actual, sanitizeCSS: (css: string) => (css.includes('SANITISE-ME') ? css.replace('SANITISE-ME', 'sanitised') : css) };
});

import { importThemeFromZip } from '../themeImport.service';

const limits = SECURITY_CONFIG.THEME_IMPORT_LIMITS;

describe('importThemeFromZip hard failures', () => {
  beforeEach(() => saveCustomThemeBundleMock.mockReset());

  it('imports a well-formed theme', async () => {
    const result = await importThemeFromZip(await buildZipFile(MINIMAL_THEME), 'site-1');
    expect(result.success).toBe(true);
    expect(result.themeName).toBe('fixture-theme');
    expect(saveCustomThemeBundleMock).toHaveBeenCalledTimes(1);
  });

  it('imports a theme wrapped in a single top-level folder', async () => {
    const wrapped = Object.fromEntries(Object.entries(MINIMAL_THEME).map(([k, v]) => [`my-theme/${k}`, v]));
    const result = await importThemeFromZip(await buildZipFile(wrapped), 'site-1');
    expect(result.success).toBe(true);
  });

  it.each([
    ['parent traversal', 'xx/evil.hbs', '../evil.hbs'],
    ['nested traversal', 'a/xx/xx/evil.hbs', 'a/../../evil.hbs'],
    ['absolute path', 'xabs.hbs', '/abs.hbs'],
    ['backslash traversal', 'xx\\xx\\evil.hbs', '..\\..\\evil.hbs'],
  ])('rejects zip-slip: %s', async (_label, placeholder, raw) => {
    const file = await buildZipFile({ ...MINIMAL_THEME, [placeholder]: 'evil' }, { [placeholder]: raw });
    const result = await importThemeFromZip(file, 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.join('\n')).toMatch(/traversal|Absolute paths|Backslashes/);
    expect(saveCustomThemeBundleMock).not.toHaveBeenCalled();
  });

  it('rejects zip-slip entries even when they sit outside a wrapping folder', async () => {
    const wrapped = Object.fromEntries(Object.entries(MINIMAL_THEME).map(([k, v]) => [`my-theme/${k}`, v]));
    const file = await buildZipFile({ ...wrapped, 'xx/evil.hbs': 'evil' }, { 'xx/evil.hbs': '../evil.hbs' });
    const result = await importThemeFromZip(file, 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.join('\n')).toMatch(/traversal/);
  });

  it('rejects blocked and unlisted file types and reports every reason', async () => {
    const file = await buildZipFile({
      ...MINIMAL_THEME,
      'scripts/run.sh': '#!/bin/sh',
      'server.php': '<?php',
      'logo.exe': 'MZ',
      'data.bin': '00',
    });
    const result = await importThemeFromZip(file, 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        'Blocked file type: scripts/run.sh',
        'Blocked file type: server.php',
        'Blocked file type: logo.exe',
        'File type not allowed: data.bin',
      ]),
    );
    expect(saveCustomThemeBundleMock).not.toHaveBeenCalled();
  });

  it('rejects an archive with too many files', async () => {
    const many: ZipEntries = { ...MINIMAL_THEME };
    for (let i = 0; i <= limits.MAX_FILE_COUNT; i++) many[`assets/f${i}.txt`] = 'x';
    const result = await importThemeFromZip(await buildZipFile(many), 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.[0]).toMatch(/Too many files/);
  });

  it('rejects a single oversized file from its declared size', async () => {
    const big = 'a'.repeat(limits.MAX_FILE_SIZE + 1);
    const result = await importThemeFromZip(await buildZipFile({ ...MINIMAL_THEME, 'styles.css': big }), 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.join('\n')).toMatch(/File too large: "styles.css"/);
  });

  it('rejects a package whose total size is over the cap', async () => {
    const chunk = () => Array.from({ length: limits.MAX_FILE_SIZE / 1024 }, (_, i) => `${i}-${Math.random()}`).join('');
    const files: ZipEntries = { ...MINIMAL_THEME };
    for (let i = 0; i < Math.ceil(limits.MAX_TOTAL_SIZE / limits.MAX_FILE_SIZE) + 1; i++) {
      files[`assets/part${i}.txt`] = chunk().padEnd(limits.MAX_FILE_SIZE - 10, 'x');
    }
    const result = await importThemeFromZip(await buildZipFile(files), 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.join('\n')).toMatch(/Total theme size too large/);
  });

  it('rejects a highly compressible archive as a probable zip bomb', async () => {
    const bomb = 'a'.repeat(limits.MAX_FILE_SIZE - 1);
    const result = await importThemeFromZip(await buildZipFile({ ...MINIMAL_THEME, 'styles.css': bomb }), 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors?.join('\n')).toMatch(/compression ratio/);
  });

  it('rejects an untrusted external script origin in a template', async () => {
    const file = await buildZipFile({
      ...MINIMAL_THEME,
      'base.hbs': '<script src="https://evil.example/x.js"></script>{{{body}}}',
    });
    const result = await importThemeFromZip(file, 'site-1');

    expect(result.success).toBe(false);
    expect(result.errors).toContain('base.hbs: Script domain is not trusted: evil.example');
  });

  it('reports a non-zip upload without throwing', async () => {
    const result = await importThemeFromZip(new File(['not a zip'], 'theme.zip'), 'site-1');
    expect(result.success).toBe(false);
    expect(result.errors?.[0]).toMatch(/Failed to load ZIP file/);
  });
});

describe('importThemeFromZip soft issues', () => {
  it('warns without blocking when a file is not referenced in the manifest', async () => {
    const result = await importThemeFromZip(await buildZipFile({ ...MINIMAL_THEME, 'notes.md': '# hi' }), 'site-1');

    expect(result.success).toBe(true);
    expect(result.warnings).toContain('File not referenced in manifest: notes.md');
  });
});

function pngBytes(width: number, height: number, extra = 0): Uint8Array {
  const bytes = new Uint8Array(33 + extra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 0);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  // Bytes that would not survive being read as text, then noise that does not compress.
  bytes.set([0xff, 0xfe, 0x80, 0x81], 29);
  let seed = 12345;
  for (let i = 33; i < bytes.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    bytes[i] = seed >> 16;
  }
  return bytes;
}

function themeWithThumbnail(extra: Record<string, string | Uint8Array> = {}, thumbnail = 'thumbnail.png') {
  return {
    ...MINIMAL_THEME,
    'theme.json': JSON.stringify({ ...JSON.parse(MINIMAL_THEME['theme.json'] as string), thumbnail }),
    ...extra,
  };
}

async function bundleOf(): Promise<Record<string, string | Blob>> {
  expect(saveCustomThemeBundleMock).toHaveBeenCalledTimes(1);
  return saveCustomThemeBundleMock.mock.calls[0][2];
}

async function bytesOfBlob(blob: Blob): Promise<number[]> {
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}

describe('importThemeFromZip thumbnails', () => {
  beforeEach(() => saveCustomThemeBundleMock.mockReset());

  it('keeps the thumbnail as the exact bytes it was, not as text', async () => {
    const png = pngBytes(1200, 900);
    const result = await importThemeFromZip(await buildZipFile(themeWithThumbnail({ 'thumbnail.png': png })), 'site-1');

    expect(result.success).toBe(true);
    const stored = (await bundleOf())['thumbnail.png'];
    expect(stored).toBeInstanceOf(Blob);
    expect(await bytesOfBlob(stored as Blob)).toEqual(Array.from(png));
  });

  it('does not warn that the thumbnail is missing from the manifest file list', async () => {
    const result = await importThemeFromZip(
      await buildZipFile(themeWithThumbnail({ 'thumbnail.png': pngBytes(1200, 900) })), 'site-1');
    expect(result.warnings ?? []).toEqual([]);
  });

  it('drops a thumbnail over 500 KB, says why, and still imports the theme', async () => {
    const big = pngBytes(1200, 900, 600 * 1024);
    const result = await importThemeFromZip(await buildZipFile(themeWithThumbnail({ 'thumbnail.png': big })), 'site-1');

    expect(result.success).toBe(true);
    expect(result.warnings?.join('\n')).toMatch(/500 KB/);
    expect(Object.keys(await bundleOf())).not.toContain('thumbnail.png');
  });

  it('keeps a thumbnail of the wrong size and says it will be cropped', async () => {
    const result = await importThemeFromZip(
      await buildZipFile(themeWithThumbnail({ 'thumbnail.png': pngBytes(800, 800) })), 'site-1');

    expect(result.success).toBe(true);
    expect(result.warnings?.join('\n')).toMatch(/800 x 800/);
    expect(Object.keys(await bundleOf())).toContain('thumbnail.png');
  });

  it('imports a theme whose thumbnail file is missing, with a warning', async () => {
    const result = await importThemeFromZip(await buildZipFile(themeWithThumbnail()), 'site-1');
    expect(result.success).toBe(true);
    expect(result.warnings?.join('\n')).toMatch(/not in the theme/);
  });

  it('keeps any other image in the theme as bytes too', async () => {
    const png = pngBytes(64, 64);
    await importThemeFromZip(await buildZipFile({ ...MINIMAL_THEME, 'assets/logo.png': png }), 'site-1');
    const stored = (await bundleOf())['assets/logo.png'];
    expect(stored).toBeInstanceOf(Blob);
    expect(await bytesOfBlob(stored as Blob)).toEqual(Array.from(png));
  });
});

describe('importThemeFromZip thumbnail edge cases', () => {
  beforeEach(() => saveCustomThemeBundleMock.mockReset());

  it('a thumbnail field that names a required file does not remove that file', async () => {
    const result = await importThemeFromZip(await buildZipFile(themeWithThumbnail({}, 'base.hbs')), 'site-1');

    expect(result.success).toBe(true);
    expect(Object.keys(await bundleOf()).sort()).toEqual(['base.hbs', 'theme.json']);
    expect(result.warnings?.join('\n')).toMatch(/PNG, JPG or WebP/);
  });

  it('a thumbnail field that names the manifest does not remove it either', async () => {
    const result = await importThemeFromZip(await buildZipFile(themeWithThumbnail({}, 'theme.json')), 'site-1');
    expect(result.success).toBe(true);
    expect(Object.keys(await bundleOf())).toContain('theme.json');
  });

  it('an over-size image the theme itself declares is kept, not dropped as a thumbnail', async () => {
    const manifest = JSON.parse(MINIMAL_THEME['theme.json'] as string);
    manifest.files.push({ path: 'hero.png', type: 'asset' });
    manifest.thumbnail = 'hero.png';
    const big = pngBytes(1200, 900, 600 * 1024);
    const result = await importThemeFromZip(
      await buildZipFile({ ...MINIMAL_THEME, 'theme.json': JSON.stringify(manifest), 'hero.png': big }), 'site-1');

    expect(result.success).toBe(true);
    expect(Object.keys(await bundleOf())).toContain('hero.png');
  });

  it('saves the sanitised stylesheet, not the one as uploaded', async () => {
    const manifest = JSON.parse(MINIMAL_THEME['theme.json'] as string);
    manifest.files.push({ path: 'styles.css', type: 'stylesheet' });
    const result = await importThemeFromZip(
      await buildZipFile({ ...MINIMAL_THEME, 'theme.json': JSON.stringify(manifest), 'styles.css': 'body { color: red; } /* SANITISE-ME */' }),
      'site-1');

    expect(result.success).toBe(true);
    expect((await bundleOf())['styles.css']).toBe('body { color: red; } /* sanitised */');
  });
});
