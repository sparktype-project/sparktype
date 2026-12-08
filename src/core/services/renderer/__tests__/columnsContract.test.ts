import { describe, expect, test } from 'vitest';
import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  SPACING_TOKENS,
  columnsAttrs,
  columnsClassNames,
  mergeOverflowColumns,
  normalizeColumns,
  type ColumnsSettings,
} from '../columnsContract';

const DEFAULTS: ColumnsSettings = {
  count: 3,
  tablet: 2,
  mobile: 1,
  gap: 'md',
  padding: 'none',
  margin: 'md',
  bg: null,
  width: 'regular',
};

describe('normalizeColumns', () => {
  test('spacing tokens are the fixed scale', () => {
    expect(SPACING_TOKENS).toEqual(['none', 'sm', 'md', 'lg', 'xl']);
  });

  test('returns the documented defaults for an empty attribute set', () => {
    expect(normalizeColumns({})).toEqual(DEFAULTS);
  });

  test('clamps count into 1 to 12 and falls back to 3 for a non-number', () => {
    expect(normalizeColumns({ count: '0' }).count).toBe(COLUMNS_MIN);
    expect(normalizeColumns({ count: '99' }).count).toBe(COLUMNS_MAX);
    expect(normalizeColumns({ count: 'abc' }).count).toBe(3);
  });

  test('clamps tablet and mobile to count', () => {
    expect(normalizeColumns({ count: '6', tablet: '9' }).tablet).toBe(6);
    expect(normalizeColumns({ count: '2', mobile: '5' }).mobile).toBe(2);
  });

  test('defaults tablet and mobile down when count is smaller', () => {
    expect(normalizeColumns({ count: '1' })).toMatchObject({ count: 1, tablet: 1, mobile: 1 });
  });

  test('falls back to the default spacing token for unknown values', () => {
    expect(normalizeColumns({ gap: 'huge' }).gap).toBe('md');
    expect(normalizeColumns({ padding: 'huge' }).padding).toBe('none');
    expect(normalizeColumns({ margin: 'huge' }).margin).toBe('md');
  });

  test('keeps a palette slug as bg and drops anything else', () => {
    expect(normalizeColumns({ bg: 'blue' }).bg).toBe('blue');
    expect(normalizeColumns({ bg: 'Not A Slug' }).bg).toBeNull();
  });

  test('normalizes an unknown width to regular', () => {
    expect(normalizeColumns({ width: 'bogus' }).width).toBe('regular');
    expect(normalizeColumns({ width: 'full' }).width).toBe('full');
  });
});

describe('columnsAttrs', () => {
  test('omits every default', () => {
    expect(Object.values(columnsAttrs(DEFAULTS)).every((value) => value === undefined)).toBe(true);
  });

  test('writes only the non-default values', () => {
    expect(
      columnsAttrs({
        ...DEFAULTS,
        count: 6,
        tablet: 3,
        mobile: 2,
        gap: 'lg',
        bg: 'blue',
        width: 'wide',
      }),
    ).toEqual({
      count: '6',
      tablet: '3',
      mobile: '2',
      gap: 'lg',
      padding: undefined,
      margin: undefined,
      bg: 'blue',
      width: 'wide',
    });
  });

  test('omits tablet when it equals the computed default for a small count', () => {
    expect(columnsAttrs({ ...DEFAULTS, count: 1, tablet: 1 }).tablet).toBeUndefined();
  });
});

describe('columnsClassNames', () => {
  test('emits the spec example classes', () => {
    const classes = columnsClassNames(
      normalizeColumns({ count: '6', tablet: '3', mobile: '2', gap: 'lg', bg: 'blue', width: 'wide' }),
    );

    expect(classes).toContain('sparktype-columns');
    expect(classes).toContain('sparktype-columns--cols-6');
    expect(classes).toContain('sparktype-columns--tablet-3');
    expect(classes).toContain('sparktype-columns--mobile-2');
    expect(classes).toContain('sparktype-columns--gap-lg');
    expect(classes).toContain('sparktype-color--blue');
    expect(classes).toContain('sparktype-columns--wide');
  });

  test('always emits the three count classes', () => {
    expect(columnsClassNames(DEFAULTS)).toEqual(
      expect.arrayContaining([
        'sparktype-columns--cols-3',
        'sparktype-columns--tablet-2',
        'sparktype-columns--mobile-1',
      ]),
    );
  });

  test('adds no colour or width modifier for defaults', () => {
    const classes = columnsClassNames(DEFAULTS);

    expect(classes.some((name) => name.startsWith('sparktype-color--'))).toBe(false);
    expect(classes).not.toContain('sparktype-columns--wide');
    expect(classes).not.toContain('sparktype-columns--full');
  });
});

describe('mergeOverflowColumns', () => {
  test('returns the list unchanged at twelve or fewer', () => {
    const columns = ['a', 'b'];

    expect(mergeOverflowColumns(columns, (into, extra) => `${into}${extra}`)).toBe(columns);
  });

  test('folds everything past twelve into the twelfth', () => {
    const columns = Array.from({ length: 14 }, (_value, index) => `c${index + 1}`);
    const merged = mergeOverflowColumns(columns, (into, extra) => `${into}+${extra}`);

    expect(merged).toHaveLength(COLUMNS_MAX);
    expect(merged[10]).toBe('c11');
    expect(merged[11]).toBe('c12+c13+c14');
  });
});
