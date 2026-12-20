import { connection } from "next/server";
import { pool } from "@/server/db";
import { log } from "@/server/log";

/** Readiness probe: the process is up and can reach Postgres. */
export async function GET() {
  await connection();
  try {
    await pool().query("select 1");
    return Response.json({ status: "ok" });
  } catch (err) {
    log.error("health check failed", { err });
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
