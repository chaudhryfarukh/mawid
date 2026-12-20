import "server-only";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type { WorkingWindow } from "@/lib/availability";
import { db } from "./db";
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

export async function createService(clinicId: string, input: ServiceInput) {
  const [row] = await db()
    .insert(services)
    .values({ clinicId, ...input })
    .returning();
  return row!;
}

/** Returns false if the service does not belong to this clinic. */
export async function updateService(clinicId: string, serviceId: string, input: ServiceInput): Promise<boolean> {
  const rows = await db()
    .update(services)
    .set(input)
    .where(and(eq(services.clinicId, clinicId), eq(services.id, serviceId)))
    .returning({ id: services.id });
  return rows.length > 0;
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
    return id;
  });
}

/** Replaces a practitioner's whole weekly schedule. Returns false for a foreign practitioner. */
export async function replaceWorkingHours(
  clinicId: string,
  practitionerId: string,
  windows: readonly WorkingWindow[],
): Promise<boolean> {
  return db().transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: practitioners.id })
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

/** Returns null if the practitioner belongs to another clinic. */
export async function addTimeOff(clinicId: string, input: TimeOffInput): Promise<string | null> {
  if (input.practitionerId) {
    const [owner] = await db()
      .select({ id: practitioners.id })
      .from(practitioners)
      .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.id, input.practitionerId)))
      .limit(1);
    if (!owner) return null;
  }
  const [row] = await db()
    .insert(timeOff)
    .values({ clinicId, ...input })
    .returning({ id: timeOff.id });
  return row!.id;
}

export async function deleteTimeOff(clinicId: string, timeOffId: string): Promise<boolean> {
  const rows = await db()
    .delete(timeOff)
    .where(and(eq(timeOff.clinicId, clinicId), eq(timeOff.id, timeOffId)))
    .returning({ id: timeOff.id });
  return rows.length > 0;
}

export interface BookingRulesInput {
  slotIntervalMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
}

export async function updateBookingRules(clinicId: string, input: BookingRulesInput): Promise<void> {
  await db().update(clinics).set(input).where(eq(clinics.id, clinicId));
}
