import { describe, expect, test } from 'vitest';
import {
  buildCheckoutReturnUrl,
  CHECKOUT_RETURN_PARAM,
  parseCheckoutReturn,
} from '../checkoutReturn';

describe('checkoutReturn', () => {
  test('builds the hash-route return URL', () => {
    expect(buildCheckoutReturnUrl('https://app.sparktype.org')).toBe(
      'https://app.sparktype.org/#/?sparktype_checkout=return',
    );
    expect(CHECKOUT_RETURN_PARAM).toBe('sparktype_checkout');
  });

  test('does not double the slash when the origin has one', () => {
    expect(buildCheckoutReturnUrl('http://localhost:3000/')).toBe(
      'http://localhost:3000/#/?sparktype_checkout=return',
    );
  });

  test('finds the marker in the search', () => {
    expect(parseCheckoutReturn({ search: '?sparktype_checkout=return', hash: '' })).toEqual({
      returning: true,
    });
  });

  test('finds the marker inside the hash route', () => {
    expect(parseCheckoutReturn({ search: '', hash: '#/?sparktype_checkout=return' })).toEqual({
      returning: true,
    });
  });

  test('finds the marker beside other hash parameters', () => {
    expect(
      parseCheckoutReturn({
        search: '?other=1',
        hash: '#/sites/site-1/edit?sparktype_checkout=return',
      }),
    ).toEqual({ returning: true });
  });

  test('ignores a different value or no marker at all', () => {
    expect(parseCheckoutReturn({ search: '?sparktype_checkout=cancel', hash: '' })).toEqual({
      returning: false,
    });
    expect(parseCheckoutReturn({ search: '', hash: '#/sites/site-1/edit' })).toEqual({
      returning: false,
    });
    expect(parseCheckoutReturn({ search: '', hash: '' })).toEqual({ returning: false });
  });
});
