import { describe, expect, test } from 'vitest';
import { remark } from 'remark';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { remarkSparktypeCards } from '../cardDirectives';
import '@/core/services/renderer/cardHandlers';

async function renderDirectives(markdown: string): Promise<string> {
  const result = await remark()
    .use(remarkDirective)
    .use(remarkSparktypeCards)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return String(result).trim();
}

function columnDivs(html: string): string[] {
  return html.match(/<div class="sparktype-column">/g) ?? [];
}

function outerClasses(html: string): string[] {
  const match = /<div class="([^"]*\bsparktype-columns\b[^"]*)"/.exec(html);

  return match ? match[1].split(/\s+/) : [];
}

const SPEC_EXAMPLE = [
  '::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}',
  ':::column',
  'First column',
  ':::',
  ':::column',
  'Second column',
  ':::',
  ':::column',
  'Third column',
  ':::',
  ':::column',
  'Fourth column',
  ':::',
  ':::column',
  'Fifth column',
  ':::',
  ':::column',
  'Sixth column',
  ':::',
  '::::',
].join('\n');

describe('columns render handler', () => {
  test('renders the spec example with every settings class and six columns', async () => {
    const html = await renderDirectives(SPEC_EXAMPLE);

    expect(outerClasses(html)).toEqual(
      expect.arrayContaining([
        'sparktype-columns',
        'sparktype-columns--cols-6',
        'sparktype-columns--tablet-3',
        'sparktype-columns--mobile-2',
        'sparktype-columns--gap-lg',
        'sparktype-columns--padding-md',
        'sparktype-columns--margin-md',
        'sparktype-color--blue',
        'sparktype-columns--wide',
      ]),
    );
    expect(columnDivs(html)).toHaveLength(6);
    expect(html).toContain('First column');
    expect(html).toContain('Sixth column');
  });

  test('shows every column that exists when count disagrees with the children', async () => {
    const markdown = [
      '::::columns{count="3"}',
      ':::column',
      'One',
      ':::',
      ':::column',
      'Two',
      ':::',
      ':::column',
      'Three',
      ':::',
      ':::column',
      'Four',
      ':::',
      ':::column',
      'Five',
      ':::',
      '::::',
    ].join('\n');
    const html = await renderDirectives(markdown);

    expect(columnDivs(html)).toHaveLength(5);
    expect(outerClasses(html)).toContain('sparktype-columns--cols-5');
  });

  test('merges children past the twelfth column into the twelfth', async () => {
    const columns = Array.from(
      { length: 13 },
      (_value, index) => `:::column\nColumn ${index + 1}\n:::`,
    ).join('\n');
    const html = await renderDirectives(`::::columns{count="13"}\n${columns}\n::::`);

    expect(columnDivs(html)).toHaveLength(12);
    expect(outerClasses(html)).toContain('sparktype-columns--cols-12');
    expect(html).toContain(
      '<div class="sparktype-column"><p>Column 12</p><p>Column 13</p></div>',
    );
  });

  test('wraps the columns in an inner element only for full width', async () => {
    const markdown = (width: string) =>
      [
        `::::columns{width="${width}"}`,
        ':::column',
        'Only column',
        ':::',
        '::::',
      ].join('\n');

    const full = await renderDirectives(markdown('full'));
    const wide = await renderDirectives(markdown('wide'));

    expect(full).toContain('<div class="sparktype-columns__inner">');
    expect(full.indexOf('sparktype-columns__inner')).toBeLessThan(
      full.indexOf('<div class="sparktype-column">'),
    );
    expect(wide).not.toContain('sparktype-columns__inner');
  });

  test('renders an unknown palette name as a class and emits no inline style', async () => {
    const html = await renderDirectives(
      '::::columns{bg="brand"}\n:::column\nBranded\n:::\n::::',
    );

    expect(outerClasses(html)).toContain('sparktype-color--brand');
    expect(html).not.toContain('style=');
  });

  test('drops an invalid background name without failing', async () => {
    const html = await renderDirectives(
      '::::columns{bg="Not A Slug"}\n:::column\nPlain\n:::\n::::',
    );

    expect(outerClasses(html).some((name) => name.startsWith('sparktype-color--'))).toBe(false);
    expect(columnDivs(html)).toHaveLength(1);
  });

  test('a callout nested inside a column still renders as a callout', async () => {
    const markdown = [
      '::::columns{count="2"}',
      ':::column',
      ':::callout{color="blue"}',
      'Nested note',
      ':::',
      ':::',
      ':::column',
      'Second',
      ':::',
      '::::',
    ].join('\n');
    const html = await renderDirectives(markdown);

    expect(columnDivs(html)).toHaveLength(2);
    expect(html).toContain('class="sparktype-callout sparktype-callout--blue"');
    expect(html).toContain('Nested note');
  });

  test('content placed directly inside the columns block is kept in the last column', async () => {
    const markdown = [
      '::::columns',
      'Intro outside a column',
      ':::column',
      'A',
      ':::',
      'Outro outside a column',
      '::::',
    ].join('\n');
    const html = await renderDirectives(markdown);

    expect(columnDivs(html)).toHaveLength(1);
    expect(html).toContain('Intro outside a column');
    expect(html).toContain('Outro outside a column');

    const lastColumn = html.slice(html.lastIndexOf('<div class="sparktype-column">'));
    expect(lastColumn).toContain('Intro outside a column');
    expect(lastColumn).toContain('Outro outside a column');
  });

  test('a card placed directly inside the columns block is kept in the last column', async () => {
    const markdown = [
      '::::columns{count="2"}',
      ':::column',
      'First',
      ':::',
      ':::callout{color="red"}',
      'Loose callout',
      ':::',
      ':::column',
      'Second',
      ':::',
      '::::',
    ].join('\n');
    const html = await renderDirectives(markdown);

    expect(columnDivs(html)).toHaveLength(2);
    expect(html).toContain('class="sparktype-callout sparktype-callout--red"');
    expect(html).toContain('Loose callout');

    const lastColumnIndex = html.lastIndexOf('<div class="sparktype-column">');
    expect(html.indexOf('sparktype-callout sparktype-callout--red')).toBeGreaterThan(lastColumnIndex);
  });

  test('a columns block with no column children keeps its nested content', async () => {
    const html = await renderDirectives(
      '::::columns\n:::callout{color="red"}\nNested note\n:::\n::::',
    );

    expect(html).toContain('class="sparktype-callout sparktype-callout--red"');
    expect(html).toContain('Nested note');
  });

  test('falls back to the children for a count that is not a number', async () => {
    const html = await renderDirectives(
      '::::columns{count="abc"}\n:::column\nOne\n:::\n:::column\nTwo\n:::\n::::',
    );

    expect(columnDivs(html)).toHaveLength(2);
    expect(outerClasses(html)).toContain('sparktype-columns--cols-2');
  });
});
