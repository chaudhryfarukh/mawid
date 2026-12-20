import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "./db";
import { log } from "./log";
import { clinics, sessions, staff, type Clinic, type StaffRole } from "./schema";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// argon2id with the OWASP-recommended floor (19 MiB, 2 passes).
const ARGON2 = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2);
}

// Verified against when the email is unknown, so a miss costs the same as a
// wrong password and response time doesn't reveal which accounts exist.
let decoyHash: Promise<string> | undefined;

export interface StaffIdentity {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  clinicId: string;
}

export async function authenticate(email: string, password: string): Promise<StaffIdentity | null> {
  const [member] = await db()
    .select()
    .from(staff)
    .where(eq(sql`lower(${staff.email})`, email.trim().toLowerCase()))
    .limit(1);

  if (!member) {
    decoyHash ??= hashPassword(randomBytes(16).toString("hex"));
    await verify(await decoyHash, password);
    log.info("login failed", { reason: "unknown_email" });
    return null;
  }

  if (!(await verify(member.passwordHash, password))) {
    log.info("login failed", { reason: "bad_password", staffId: member.id });
    return null;
  }

  return { id: member.id, name: member.name, email: member.email, role: member.role, clinicId: member.clinicId };
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(staffId: string, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db().transaction(async (tx) => {
    // Opportunistic cleanup keeps the table from growing without a cron job.
    await tx.delete(sessions).where(and(eq(sessions.staffId, staffId), lt(sessions.expiresAt, now)));
    await tx.insert(sessions).values({ id: digest(token), staffId, expiresAt });
  });
  return { token, expiresAt };
}

export interface SessionContext {
  staff: StaffIdentity;
  clinic: Clinic;
}

export async function findSession(token: string, now = new Date()): Promise<SessionContext | null> {
  const [row] = await db()
    .select({ staff, clinic: clinics })
    .from(sessions)
    .innerJoin(staff, eq(staff.id, sessions.staffId))
    .innerJoin(clinics, eq(clinics.id, staff.clinicId))
    .where(and(eq(sessions.id, digest(token)), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  const { staff: s, clinic } = row;
  return { staff: { id: s.id, name: s.name, email: s.email, role: s.role, clinicId: s.clinicId }, clinic };
}

export async function deleteSession(token: string): Promise<void> {
  await db().delete(sessions).where(eq(sessions.id, digest(token)));
}
