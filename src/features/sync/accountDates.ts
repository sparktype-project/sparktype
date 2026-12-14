/**
 * The dates the account screens show in words.
 *
 * A date the person has to act on (a purge, an expiring download) is formatted in their own
 * locale rather than hard-coded British English, so it reads the way their device reads dates.
 * The year appears only when it is not the current one, where an otherwise ambiguous
 * "3 January" would hide how long they have.
 */

const DAY_AND_MONTH: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };

/** `27 December`, or `3 January 2027` when the date falls in another year. */
export function formatAccountDate(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const options: Intl.DateTimeFormatOptions = { ...DAY_AND_MONTH };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(undefined, options).format(date);
}
