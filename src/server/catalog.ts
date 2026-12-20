import "server-only";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { WorkingWindow } from "@/lib/availability";
import { audit, type Actor, type Names } from "./audit";
import { db, type Database, type Transaction } from "./db";
import { clinics, practitioners, practitionerServices, services, timeOff, workingHours } from "./schema";

/*
 * Staff-facing reads and writes. Every function takes the clinic id from the
 * caller's session as its first argument and includes it in every WHERE
 * clause; an id from another clinic behaves exactly like an id that does not
 * exist.
 */

export function listServices(clinicId: string) {
  return db().select().from(services).where(eq(services.clinicId, clinicId)).orderBy(asc(services.nameEn));
}

export interface ServiceInput {
  nameEn: string;
  nameAr: string;
  durationMinutes: number;
  bufferMinutes: number;
  priceMinor: number;
  active: boolean;
}

const names = (row: { nameEn: string; nameAr: string }): Names => ({ en: row.nameEn, ar: row.nameAr });

export async function createService(clinicId: string, input: ServiceInput, actor: Actor) {
  return db().transaction(async (tx) => {
    const [row] = await tx
      .insert(services)
      .values({ clinicId, ...input })
      .returning();
    await audit(tx, clinicId, actor, row!.id, { action: "service.created", details: { name: names(row!) } });
    return row!;
  });
}

/** Returns false if the service does not belong to this clinic. */
export async function updateService(clinicId: string, serviceId: string, input: ServiceInput, actor: Actor): Promise<boolean> {
  return db().transaction(async (tx) => {
    const rows = await tx
      .update(services)
      .set(input)
      .where(and(eq(services.clinicId, clinicId), eq(services.id, serviceId)))
      .returning({ id: services.id });
    if (rows.length === 0) return false;
    await audit(tx, clinicId, actor, serviceId, { action: "service.updated", details: { name: names(input) } });
    return true;
  });
}

export async function listPractitioners(clinicId: string) {
  const [rows, links] = await Promise.all([
    db().select().from(practitioners).where(eq(practitioners.clinicId, clinicId)).orderBy(asc(practitioners.nameEn)),
    db()
      .select({ practitionerId: practitionerServices.practitionerId, serviceId: practitionerServices.serviceId })
      .from(practitionerServices)
      .where(eq(practitionerServices.clinicId, clinicId)),
  ]);
  return rows.map((p) => ({
    ...p,
    serviceIds: links.filter((l) => l.practitionerId === p.id).map((l) => l.serviceId),
  }));
}

export async function getPractitioner(clinicId: string, practitionerId: string) {
  const [row] = await db()
    .select()
    .from(practitioners)
    .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.id, practitionerId)))
    .limit(1);
  if (!row) return null;

  const [links, hours] = await Promise.all([
    db()
      .select({ serviceId: practitionerServices.serviceId })
      .from(practitionerServices)
      .where(and(eq(practitionerServices.clinicId, clinicId), eq(practitionerServices.practitionerId, practitionerId))),
    db()
      .select({ weekday: workingHours.weekday, start: workingHours.startTime, end: workingHours.endTime })
      .from(workingHours)
      .where(and(eq(workingHours.clinicId, clinicId), eq(workingHours.practitionerId, practitionerId)))
      .orderBy(asc(workingHours.weekday), asc(workingHours.startTime)),
  ]);

  return {
    ...row,
    serviceIds: links.map((l) => l.serviceId),
    workingHours: hours.map((h) => ({ weekday: h.weekday, start: h.start.slice(0, 5), end: h.end.slice(0, 5) })),
  };
}

export interface PractitionerInput {
  nameEn: string;
  nameAr: string;
  titleEn: string;
  titleAr: string;
  active: boolean;
  serviceIds: string[];
}

async function ownedServiceIds(clinicId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db()
    .select({ id: services.id })
    .from(services)
    .where(and(eq(services.clinicId, clinicId), inArray(services.id, ids)));
  return rows.map((r) => r.id);
}

/** Creates when `practitionerId` is null. Returns the id, or null if it belongs to another clinic. */
export async function savePractitioner(
  clinicId: string,
  practitionerId: string | null,
  input: PractitionerInput,
  actor: Actor,
): Promise<string | null> {
  const { serviceIds, ...fields } = input;
  // The composite FK would reject foreign ids anyway; filtering first turns
  // a tampered form into a no-op instead of a 500.
  const allowed = await ownedServiceIds(clinicId, serviceIds);

  return db().transaction(async (tx) => {
    let id = practitionerId;
    if (id) {
      const updated = await tx
        .update(practitioners)
        .set(fields)
        .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.id, id)))
        .returning({ id: practitioners.id });
      if (updated.length === 0) return null;
      await tx
        .delete(practitionerServices)
        .where(and(eq(practitionerServices.clinicId, clinicId), eq(practitionerServices.practitionerId, id)));
    } else {
      const [created] = await tx
        .insert(practitioners)
        .values({ clinicId, ...fields })
        .returning({ id: practitioners.id });
      id = created!.id;
    }

    if (allowed.length > 0) {
      await tx
        .insert(practitionerServices)
        .values(allowed.map((serviceId) => ({ clinicId, practitionerId: id!, serviceId })));
    }
    await audit(tx, clinicId, actor, id, {
      action: practitionerId ? "practitioner.updated" : "practitioner.created",
      details: { name: names(fields) },
    });
    return id;
  });
}

/** Replaces a practitioner's whole weekly schedule. Returns false for a foreign practitioner. */
export async function replaceWorkingHours(
  clinicId: string,
  practitionerId: string,
  windows: readonly WorkingWindow[],
  actor: Actor,
): Promise<boolean> {
  return db().transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: practitioners.id, nameEn: practitioners.nameEn, nameAr: practitioners.nameAr })
      .from(practitioners)
      .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.id, practitionerId)))
      .for("update");
    if (!owner) return false;

    await tx
      .delete(workingHours)
      .where(and(eq(workingHours.clinicId, clinicId), eq(workingHours.practitionerId, practitionerId)));
    if (windows.length > 0) {
      await tx.insert(workingHours).values(
        windows.map((w) => ({ clinicId, practitionerId, weekday: w.weekday, startTime: w.start, endTime: w.end })),
      );
    }
    await audit(tx, clinicId, actor, practitionerId, { action: "hours.replaced", details: { practitioner: names(owner) } });
    return true;
  });
}

export function upcomingTimeOff(clinicId: string, after: Date) {
  return db()
    .select({
      id: timeOff.id,
      practitionerId: timeOff.practitionerId,
      startsAt: timeOff.startsAt,
      endsAt: timeOff.endsAt,
      reason: timeOff.reason,
    })
    .from(timeOff)
    .where(and(eq(timeOff.clinicId, clinicId), gt(timeOff.endsAt, after)))
    .orderBy(asc(timeOff.startsAt));
}

export interface TimeOffInput {
  practitionerId: string | null;
  startsAt: Date;
  endsAt: Date;
  reason: string;
}

async function practitionerNames(
  exec: Database | Transaction,
  clinicId: string,
  practitionerId: string | null,
): Promise<Names | null | undefined> {
  if (!practitionerId) return null;
  const [row] = await exec
    .select({ nameEn: practitioners.nameEn, nameAr: practitioners.nameAr })
    .from(practitioners)
    .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.id, practitionerId)))
    .limit(1);
  return row ? names(row) : undefined;
}

/** Returns null if the practitioner belongs to another clinic. */
export async function addTimeOff(clinicId: string, input: TimeOffInput, actor: Actor): Promise<string | null> {
  const practitioner = await practitionerNames(db(), clinicId, input.practitionerId);
  if (practitioner === undefined) return null;
  return db().transaction(async (tx) => {
    const [row] = await tx
      .insert(timeOff)
      .values({ clinicId, ...input })
      .returning({ id: timeOff.id });
    await audit(tx, clinicId, actor, row!.id, {
      action: "time_off.added",
      details: { practitioner, from: input.startsAt.toISOString(), to: input.endsAt.toISOString(), reason: input.reason },
    });
    return row!.id;
  });
}

export async function deleteTimeOff(clinicId: string, timeOffId: string, actor: Actor): Promise<boolean> {
  return db().transaction(async (tx) => {
    const [row] = await tx
      .delete(timeOff)
      .where(and(eq(timeOff.clinicId, clinicId), eq(timeOff.id, timeOffId)))
      .returning();
    if (!row) return false;
    await audit(tx, clinicId, actor, timeOffId, {
      action: "time_off.removed",
      details: {
        practitioner: (await practitionerNames(tx, clinicId, row.practitionerId)) ?? null,
        from: row.startsAt.toISOString(),
        to: row.endsAt.toISOString(),
        reason: row.reason,
      },
    });
    return true;
  });
}

export interface BookingRulesInput {
  slotIntervalMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
}

export async function updateBookingRules(clinicId: string, input: BookingRulesInput, actor: Actor): Promise<void> {
  await db().transaction(async (tx) => {
    await tx.update(clinics).set(input).where(eq(clinics.id, clinicId));
    await audit(tx, clinicId, actor, null, { action: "booking_rules.updated", details: { ...input } });
  });
}
