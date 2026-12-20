export const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/mawid_test";

export function assertTestDatabase(url: string) {
  // These tests TRUNCATE every table; never point them at a real database.
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error(`refusing to run integration tests against ${new URL(url).pathname.slice(1)}`);
  }
}
