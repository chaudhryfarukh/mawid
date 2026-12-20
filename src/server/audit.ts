import "server-only";
import { desc, eq } from "drizzle-orm";
import type { SessionContext } from "./auth";
import { db, type Database, type Transaction } from "./db";
import { auditLog } from "./schema";

export type Actor = { kind: "staff"; staffId: string; name: string } | { kind: "patient" };

export const actorOf = (session: SessionContext): Actor => ({ kind: "staff", staffId: session.staff.id, name: session.staff.name });

/** Patients act through their signed link and have no account to name. */
export const PATIENT: Actor = { kind: "patient" };

/** Names are stored in both languages so the log reads right in either. */
export type Names = { en: string; ar: string };

export type AuditEntry =
  | { action: "appointment.cancelled"; details: { reference: string } }
  | { action: "appointment.rescheduled"; details: { reference: string; from: string; to: string } }
  | { action: "appointment.status_changed"; details: { reference: string; status: string } }
  | { action: "service.created" | "service.updated"; details: { name: Names } }
  | { action: "practitioner.created" | "practitioner.updated"; details: { name: Names } }
  | { action: "hours.replaced"; details: { practitioner: Names } }
  | { action: "time_off.added" | "time_off.removed"; details: { practitioner: Names | null; from: string; to: string; reason: string } }
  | { action: "booking_rules.updated"; details: { slotIntervalMinutes: number; minNoticeMinutes: number; maxAdvanceDays: number } }
  | { action: "appointments.exported"; details: { from: string; to: string; count: number } };

export type AuditAction = AuditEntry["action"];

/**
 * Appends an entry. Pass the transaction that made the change, so the
 * change and its record commit or roll back together.
 */
export async function audit(
  tx: Database | Transaction,
  clinicId: string,
  actor: Actor,
  subjectId: string | null,
  entry: AuditEntry,
): Promise<void> {
  await tx.insert(auditLog).values({
    clinicId,
    actorKind: actor.kind,
    staffId: actor.kind === "staff" ? actor.staffId : null,
    actorName: actor.kind === "staff" ? actor.name : "",
    action: entry.action,
    subjectId,
    details: entry.details,
  });
}

export async function recentActivity(clinicId: string, limit = 50) {
  const rows = await db()
    .select()
    .from(auditLog)
    .where(eq(auditLog.clinicId, clinicId))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, entry: { action: r.action, details: r.details } as AuditEntry }));
}
