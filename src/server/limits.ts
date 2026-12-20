import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { fixedWindow } from "@/lib/rate-limit";
import { db } from "./db";
import { env } from "./env";
import { rateLimits } from "./schema";

/*
 * Counters live in Postgres rather than process memory so they hold across
 * several app instances and restarts, at the cost of one upsert per counted
 * request. That is cheap next to the booking it guards; something hit on
 * every page view would want Redis instead.
 */

export interface Limit {
  name: string;
  max: number;
  windowSeconds: number;
}

export const limits = {
  /** Every booking form submission, valid or not, from one address. */
  bookingPerAddress: { name: "book:addr", max: 10, windowSeconds: 10 * 60 },
  /** Bookings for one phone number, so rotating addresses can't fill a diary in one name. */
  bookingPerPhone: { name: "book:phone", max: 5, windowSeconds: 60 * 60 },
  /** Failed staff sign-ins from one address. */
  signInFailuresPerAddress: { name: "login:addr", max: 30, windowSeconds: 15 * 60 },
  /** Failed sign-ins for one email, wherever they come from. */
  signInFailuresPerEmail: { name: "login:email", max: 10, windowSeconds: 15 * 60 },
} satisfies Record<string, Limit>;

export interface Verdict {
  allowed: boolean;
  retryAfterSeconds: number;
}

const bucketOf = (limit: Limit, key: string) =>
  `${limit.name}:${createHmac("sha256", env().APP_SECRET).update(`rate-limit:${key}`).digest("base64url")}`;

/** Counts one request against `key` and says whether it is within the limit. */
export async function consume(limit: Limit, key: string, now = new Date()): Promise<Verdict> {
  const window = fixedWindow(now, limit.windowSeconds);
  const [row] = await db()
    .insert(rateLimits)
    .values({ bucket: bucketOf(limit, key), windowStart: window.start })
    .onConflictDoUpdate({ target: [rateLimits.bucket, rateLimits.windowStart], set: { hits: sql`${rateLimits.hits} + 1` } })
    .returning({ hits: rateLimits.hits });

  // The first hit of a window is rare enough to pay for cleanup.
  if (row!.hits === 1) await sweep(now);
  return { allowed: row!.hits <= limit.max, retryAfterSeconds: window.resetsIn };
}

/** Whether `key` still has room under the limit, without counting this request. */
export async function check(limit: Limit, key: string, now = new Date()): Promise<Verdict> {
  const window = fixedWindow(now, limit.windowSeconds);
  const [row] = await db()
    .select({ hits: rateLimits.hits })
    .from(rateLimits)
    .where(and(eq(rateLimits.bucket, bucketOf(limit, key)), eq(rateLimits.windowStart, window.start)));
  return { allowed: (row?.hits ?? 0) < limit.max, retryAfterSeconds: window.resetsIn };
}

const KEEP_MS = 24 * 60 * 60 * 1000;

async function sweep(now: Date) {
  await db()
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, new Date(now.getTime() - KEEP_MS)));
}
