import { execFileSync } from "node:child_process";

/** Migrate and seed the e2e database so every run starts from the demo data. */
export default function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/mawid_test",
    // Same value the webServer gets in playwright.config.ts; CI has no .env file.
    APP_SECRET: process.env.APP_SECRET ?? "e2e-secret-that-is-at-least-32-characters",
  };
  execFileSync("npm", ["run", "--silent", "db:migrate"], { env, stdio: "inherit" });
  execFileSync("npm", ["run", "--silent", "db:seed"], { env, stdio: "inherit" });
}
