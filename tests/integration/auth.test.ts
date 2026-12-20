import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { SESSION_TTL_MS, authenticate, createSession, deleteSession, findSession } from "@/server/auth";
import { closeDb, db } from "@/server/db";
import { makeClinic, makeStaff, resetDb } from "./fixtures";

let clinicId: string;

beforeEach(async () => {
  await resetDb();
  clinicId = (await makeClinic("auth-test")).clinic.id;
  await makeStaff(clinicId, "Owner@Clinic.Example", "correct horse battery staple");
});

afterAll(closeDb);

describe("authenticate", () => {
  it("accepts the right password with a case-insensitive email", async () => {
    const who = await authenticate("owner@clinic.example", "correct horse battery staple");
    expect(who).toMatchObject({ email: "Owner@Clinic.Example", role: "owner", clinicId });
  });

  it("rejects a wrong password and an unknown email alike", async () => {
    expect(await authenticate("owner@clinic.example", "wrong")).toBeNull();
    expect(await authenticate("nobody@clinic.example", "correct horse battery staple")).toBeNull();
  });

  it("stores an argon2id hash, never the password", async () => {
    const { rows } = await db().execute(sql`select password_hash from staff`);
    expect((rows[0] as { password_hash: string }).password_hash).toMatch(/^\$argon2id\$/);
  });
});

describe("sessions", () => {
  it("resolves a fresh token to the staff member and clinic", async () => {
    const who = (await authenticate("owner@clinic.example", "correct horse battery staple"))!;
    const { token } = await createSession(who.id);
    const session = await findSession(token);
    expect(session?.staff.id).toBe(who.id);
    expect(session?.clinic.id).toBe(clinicId);
  });

  it("stores only a digest of the token", async () => {
    const who = (await authenticate("owner@clinic.example", "correct horse battery staple"))!;
    const { token } = await createSession(who.id);
    const { rows } = await db().execute(sql`select id from sessions`);
    expect((rows[0] as { id: string }).id).not.toBe(token);
    expect((rows[0] as { id: string }).id).toMatch(/^[0-9a-f]{64}$/);
  });

  it("expires and can be revoked", async () => {
    const who = (await authenticate("owner@clinic.example", "correct horse battery staple"))!;
    const issued = new Date("2030-01-01T00:00:00Z");
    const { token } = await createSession(who.id, issued);

    expect(await findSession(token, new Date(issued.getTime() + SESSION_TTL_MS - 1000))).not.toBeNull();
    expect(await findSession(token, new Date(issued.getTime() + SESSION_TTL_MS + 1000))).toBeNull();

    const fresh = await createSession(who.id);
    await deleteSession(fresh.token);
    expect(await findSession(fresh.token)).toBeNull();
  });

  it("rejects made-up tokens", async () => {
    expect(await findSession("not-a-real-token")).toBeNull();
  });
});
