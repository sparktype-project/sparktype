import { countWords } from '../wordCount';

describe('countWords', () => {
  test('empty and whitespace-only documents have no words', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  \n\n ')).toBe(0);
  });

  test('counts words and ignores markdown syntax', () => {
    expect(countWords('# Title\n\nHello world')).toBe(3);
    expect(countWords('- one\n- two\n\n> three **four**')).toBe(4);
  });

  test('images and code fences add nothing', () => {
    expect(countWords('![alt text](x.png)')).toBe(0);
    expect(countWords('```js\nconst a = 1;\n```')).toBe(0);
  });

  test('a link counts its text, not its address', () => {
    expect(countWords('[two words](https://example.test/some/path)')).toBe(2);
  });

  test('keeps contractions and hyphenated words whole, and counts non-Latin words', () => {
    expect(countWords("don't well-known")).toBe(2);
    expect(countWords('café naïve 日本語')).toBe(3);
  });
});
