import { execFileSync } from "node:child_process";

/** Migrate and seed the e2e database so every run starts from the demo data. */
export default function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/mawid_test",
  };
  execFileSync("npm", ["run", "--silent", "db:migrate"], { env, stdio: "inherit" });
  execFileSync("npm", ["run", "--silent", "db:seed"], { env, stdio: "inherit" });
}
