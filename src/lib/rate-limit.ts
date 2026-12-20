/*
 * The pure half of rate limiting: which window a moment falls in, and which
 * address a request came from. Counting lives in server/limits.ts.
 */

export interface Window {
  start: Date;
  /** Seconds until the window closes and the count starts again. */
  resetsIn: number;
}

/**
 * Fixed windows aligned to the epoch, so every key rolls over at the same
 * moment. A client can fit up to twice the limit across a boundary; a
 * sliding log would be exact but costs a row per request.
 */
export function fixedWindow(now: Date, seconds: number): Window {
  const size = seconds * 1000;
  const start = Math.floor(now.getTime() / size) * size;
  return { start: new Date(start), resetsIn: Math.ceil((start + size - now.getTime()) / 1000) };
}

/**
 * The client address, read from X-Forwarded-For.
 *
 * Each reverse proxy appends the peer it saw, and Next fills the header in
 * with the socket address when it is missing. So with `proxyHops` proxies in
 * front of the app, the entry that many places from the right is what the
 * outermost one saw; anything further left came from the client and can be
 * forged. With no proxy the last entry is the best there is, and a client
 * that sends its own header can pick its key: run behind a proxy.
 */
export function clientAddress(forwardedFor: string | null, proxyHops: number): string {
  const entries = (forwardedFor ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) return "unknown";
  return entries[Math.max(entries.length - Math.max(proxyHops, 1), 0)]!;
}
