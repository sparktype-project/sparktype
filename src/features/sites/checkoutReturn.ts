/**
 * The marker Stripe sends the browser back with after checkout.
 *
 * The service uses one return URL for a paid checkout and for a cancelled one, so the marker
 * only says "this is a checkout return". The billing state decides what happened.
 *
 * The editor uses hash routing, so the marker is placed inside the hash route
 * (`#/?sparktype_checkout=return`). It is read from either the search or the hash, mirroring
 * `src/features/sync/signInReturn.ts`.
 */

export const CHECKOUT_RETURN_PARAM = 'sparktype_checkout';
export const CHECKOUT_RETURN_VALUE = 'return';

/** Where the browser should come back to after checkout. */
export function buildCheckoutReturnUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/#/?${CHECKOUT_RETURN_PARAM}=${CHECKOUT_RETURN_VALUE}`;
}

function queryStrings(location: { search: string; hash: string }): string[] {
  const queries: string[] = [];

  const search = location.search.replace(/^\?/, '');
  if (search) queries.push(search);

  const hash = location.hash.replace(/^#/, '');
  const questionMark = hash.indexOf('?');
  if (questionMark !== -1) {
    const hashQuery = hash.slice(questionMark + 1);
    if (hashQuery) queries.push(hashQuery);
  }

  return queries;
}

/** Whether the current URL is the return from checkout, in the search or inside the hash. */
export function parseCheckoutReturn(location: { search: string; hash: string }): {
  returning: boolean;
} {
  for (const query of queryStrings(location)) {
    if (new URLSearchParams(query).get(CHECKOUT_RETURN_PARAM) === CHECKOUT_RETURN_VALUE) {
      return { returning: true };
    }
  }

  return { returning: false };
}
