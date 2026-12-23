import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { blockStylesPath } from '../lib/blockStyles.js';

const read = (file) => fs.readFileSync(file, 'utf8');

describe('page links in theme templates', () => {
  test('address pages by folder, never by index.html', () => {
    const templates = ['themes', 'scripts/themes/templates'].flatMap((root) =>
      fs.readdirSync(root, { recursive: true }).filter((file) => file.endsWith('.hbs')).map((file) => `${root}/${file}`));

    expect(templates.length).toBeGreaterThan(0);
    expect(templates.filter((file) => read(file).includes('index.html'))).toEqual([]);
  });
});

describe('the new-theme template', () => {
  test('imports the block styles, which cover every content block', () => {
    expect(read('scripts/themes/templates/theme/src/styles.css')).toContain("@import './blocks.css';");
    const css = read(blockStylesPath);
    for (const block of ['figure', 'gallery', 'columns', 'callout', 'cta', 'pager']) {
      expect(css).toContain(`/* sparktype-${block}: begin */`);
    }
  });
});
