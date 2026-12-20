import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "./env";
import { log } from "./log";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Survive dev-server hot reloads without leaking a pool per reload.
const globalForDb = globalThis as unknown as { mawidPool?: Pool; mawidDb?: Database };

export function pool(): Pool {
  if (!globalForDb.mawidPool) {
    const p = new Pool({
      connectionString: env().DATABASE_URL,
      max: 10,
      connectionTimeoutMillis: 5_000,
      // A stuck query should surface as an error, not as a hung request.
      statement_timeout: 10_000,
      idle_in_transaction_session_timeout: 15_000,
    });
    p.on("error", (err) => log.error("idle postgres client error", { err }));
    globalForDb.mawidPool = p;
  }
  return globalForDb.mawidPool;
}

export function db(): Database {
  globalForDb.mawidDb ??= drizzle(pool(), { schema });
  return globalForDb.mawidDb;
}

export async function closeDb(): Promise<void> {
  const p = globalForDb.mawidPool;
  globalForDb.mawidPool = undefined;
  globalForDb.mawidDb = undefined;
  await p?.end();
}

/** Postgres SQLSTATE of an error thrown by pg, looking through Drizzle's wrapper. */
export function pgErrorCode(err: unknown): string | undefined {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

export function pgConstraint(err: unknown): string | undefined {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const constraint = (e as { constraint?: unknown }).constraint;
    if (typeof constraint === "string") return constraint;
  }
  return undefined;
}
