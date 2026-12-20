import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { assertTestDatabase, testDatabaseUrl } from "./database-url";

export default async function setup() {
  assertTestDatabase(testDatabaseUrl);
  const pool = new Pool({ connectionString: testDatabaseUrl, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  } finally {
    await pool.end();
  }
}
