/** A typed colour as a lowercase `#rrggbb`, or null if it is not a complete 6-digit hex colour. */
export function normalizeHexColour(typed: string): string | null {
  const text = typed.trim();
  const digits = text.startsWith('#') ? text.slice(1) : text;
  return /^[0-9a-f]{6}$/i.test(digits) ? `#${digits.toLowerCase()}` : null;
}
