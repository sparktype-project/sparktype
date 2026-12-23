import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { ThemeManifest } from '@/core/types';
import { resolveThemeStylesheets } from '../themeStylesheets';

const { files } = vi.hoisted(() => ({ files: new Map<string, string | Blob>() }));

vi.mock('@/core/services/config/configHelpers.service', () => ({
  isCoreTheme: (name: string) => name === 'sparksite',
  getThemeAssetContent: vi.fn(async (_site: unknown, _theme: string, path: string) => {
    const file = files.get(path);
    return typeof file === 'string' ? file : null;
  }),
  getThemeAssetBytes: vi.fn(async (_site: unknown, _theme: string, path: string) => {
    const file = files.get(path);
    return file === undefined ? null : file instanceof Blob ? file : new Blob([file]);
  }),
}));

const site = { siteId: 's' };
const manifest = { stylesheets: [{ path: 'styles.css', type: 'main' }] } as unknown as ThemeManifest;
const preview = { siteRootPath: '/', isExport: false, forIframe: true };
const decode = (href: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(href.split(',')[1]), (c) => c.charCodeAt(0)));

describe('resolveThemeStylesheets', () => {
  beforeEach(() => files.clear());

  test('an export links the published file for every theme', async () => {
    const [sheet] = await resolveThemeStylesheets(site, 'mine', manifest, {
      siteRootPath: '/', isExport: true, relativeAssetPath: '../',
    });
    expect(sheet.href).toBe('../_site/themes/mine/styles.css');
  });

  test('a preview of a built-in theme links the served file', async () => {
    const [sheet] = await resolveThemeStylesheets(site, 'sparksite', manifest, preview);
    expect(sheet.href).toBe('/themes/sparksite/styles.css');
  });

  test('a preview of an imported theme carries the stylesheet itself', async () => {
    files.set('styles.css', 'body::before{content:"“é”"}');
    const [sheet] = await resolveThemeStylesheets(site, 'mine', manifest, preview);
    expect(sheet.href).toMatch(/^data:text\/css;charset=utf-8;base64,/);
    expect(decode(sheet.href)).toBe('body::before{content:"“é”"}');
    expect(sheet.type).toBe('main');
  });

  test('files the stylesheet refers to are carried too, and outside addresses are left alone', async () => {
    files.set('css/main.css', [
      '@import "./extra.css";',
      '@font-face{src:url("../fonts/a.woff2?v=1") format("woff2"),url(https://cdn.example/a.woff2)}',
      '.a{mask:url(#clip);background:url(data:image/png;base64,AA)}',
      '.b{background:url(missing.png)}',
    ].join('\n'));
    files.set('css/extra.css', '.x{color:red}');
    files.set('fonts/a.woff2', new Blob(['font'], { type: 'font/woff2' }));

    const [sheet] = await resolveThemeStylesheets(
      site, 'mine',
      { stylesheets: [{ path: 'css/main.css', type: 'main' }] } as unknown as ThemeManifest,
      preview,
    );
    const css = decode(sheet.href);

    expect(css).toContain(`src:url("data:font/woff2;base64,${btoa('font')}") format("woff2")`);
    expect(css).toContain('url(https://cdn.example/a.woff2)');
    expect(css).toContain('url(#clip)');
    expect(css).toContain('url(data:image/png;base64,AA)');
    expect(css).toContain('url(missing.png)');
    const imported = /@import "(data:[^"]+)"/.exec(css);
    expect(decode(imported![1])).toBe('.x{color:red}');
  });

  test('stylesheets that import each other do not loop', async () => {
    files.set('styles.css', '@import "other.css";');
    files.set('other.css', '@import "styles.css";.o{}');
    const [sheet] = await resolveThemeStylesheets(site, 'mine', manifest, preview);
    expect(sheet.href).toMatch(/^data:text\/css/);
  });

  test('falls back to the address when the stylesheet is not in storage', async () => {
    const [sheet] = await resolveThemeStylesheets(site, 'mine', manifest, preview);
    expect(sheet.href).toBe('/themes/mine/styles.css');
  });
});
