import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { blockStylesPath } from '../lib/blockStyles.js';

const read = (file) => fs.readFileSync(file, 'utf8');

describe('the new-theme template', () => {
  test('imports the block styles, which cover every content block', () => {
    expect(read('scripts/themes/templates/theme/src/styles.css')).toContain("@import './blocks.css';");
    const css = read(blockStylesPath);
    for (const block of ['figure', 'gallery', 'columns', 'callout', 'cta', 'pager']) {
      expect(css).toContain(`/* sparktype-${block}: begin */`);
    }
  });
});
