/**
 * Tiny deterministic helpers shared by the server selector and the client
 * fallback. Keeping them in their own module avoids pulling the quote dataset
 * into the browser bundle.
 */

/** FNV-1a over UTF-16 code units. Stable across runs and platforms. */
export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Days since the Unix epoch for a `YYYY-MM-DD` calendar date. */
export function dayNumber(date: string): number {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed)) return 0;
  return Math.floor(parsed / 86_400_000);
}

/**
 * Opaque per-person seed. The raw user id never leaves the client: the server
 * only needs a stable string to vary the quote between accounts.
 */
export function quoteSeed(value: string): string {
  return hashString(value).toString(36);
}
