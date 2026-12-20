import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/server/db";
import { check, consume, type Limit } from "@/server/limits";
import { rateLimits } from "@/server/schema";
import { resetDb } from "./fixtures";

const limit: Limit = { name: "test", max: 3, windowSeconds: 600 };
const NOW = new Date("2030-01-01T10:01:00Z");

beforeEach(resetDb);
afterAll(closeDb);

describe("consume", () => {
  it("allows up to the limit in a window, then refuses", async () => {
    const verdicts = [];
    for (let i = 0; i < 5; i++) verdicts.push(await consume(limit, "203.0.113.7", NOW));
    expect(verdicts.map((v) => v.allowed)).toEqual([true, true, true, false, false]);
    expect(verdicts[4]!.retryAfterSeconds).toBe(540);
  });

  it("counts each key separately", async () => {
    for (let i = 0; i < 3; i++) await consume(limit, "203.0.113.7", NOW);
    expect((await consume(limit, "203.0.113.7", NOW)).allowed).toBe(false);
    expect((await consume(limit, "203.0.113.8", NOW)).allowed).toBe(true);
    expect((await consume({ ...limit, name: "other" }, "203.0.113.7", NOW)).allowed).toBe(true);
  });

  it("starts counting again in the next window", async () => {
    for (let i = 0; i < 4; i++) await consume(limit, "203.0.113.7", NOW);
    expect((await consume(limit, "203.0.113.7", new Date("2030-01-01T10:10:00Z"))).allowed).toBe(true);
  });

  it("does not let concurrent requests slip past the limit", async () => {
    const verdicts = await Promise.all(Array.from({ length: 12 }, () => consume(limit, "+966501234567", NOW)));
    expect(verdicts.filter((v) => v.allowed)).toHaveLength(3);
  });

  it("stores neither addresses nor phone numbers in the clear", async () => {
    await consume(limit, "+966501234567", NOW);
    const rows = await db().select({ bucket: rateLimits.bucket }).from(rateLimits);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.bucket).toMatch(/^test:[A-Za-z0-9_-]{43}$/);
    expect(rows[0]!.bucket).not.toContain("966");
  });

  it("clears out day-old windows when a new one opens", async () => {
    await consume(limit, "203.0.113.7", new Date("2029-12-30T10:00:00Z"));
    await consume(limit, "203.0.113.7", NOW);
    const [{ count }] = (await db().execute(sql`select count(*)::int as count from rate_limits`)).rows as [{ count: number }];
    expect(count).toBe(1);
  });
});

describe("check", () => {
  it("reports the state without counting", async () => {
    for (let i = 0; i < 5; i++) expect((await check(limit, "nada@clinic.example", NOW)).allowed).toBe(true);
    await consume(limit, "nada@clinic.example", NOW);
    await consume(limit, "nada@clinic.example", NOW);
    expect((await check(limit, "nada@clinic.example", NOW)).allowed).toBe(true);
    await consume(limit, "nada@clinic.example", NOW);
    expect((await check(limit, "nada@clinic.example", NOW)).allowed).toBe(false);
  });
});
