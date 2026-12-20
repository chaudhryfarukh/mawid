import "server-only";
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { availableSlots, isBookable, type BookingRules, type DayAvailability, type Interval } from "@/lib/availability";
import { newReference } from "@/lib/reference";
import { addDays, addMinutes, instantToCivil, zonedToInstant, type CivilDate } from "@/lib/time";
import { db, pgConstraint, pgErrorCode } from "./db";
import { log } from "./log";
import {
  appointments,
  practitioners,
  practitionerServices,
  services,
  timeOff,
  workingHours,
  type Appointment,
  type Clinic,
} from "./schema";

export function rulesFor(clinic: Clinic): BookingRules {
  return {
    timeZone: clinic.timeZone,
    slotIntervalMinutes: clinic.slotIntervalMinutes,
    minNoticeMinutes: clinic.minNoticeMinutes,
    maxAdvanceDays: clinic.maxAdvanceDays,
  };
}

/** The service and practitioner, if both are active in this clinic and the practitioner offers the service. */
async function findOffering(clinicId: string, serviceId: string, practitionerId: string) {
  const [row] = await db()
    .select({ service: services, practitioner: practitioners })
    .from(practitionerServices)
    .innerJoin(services, and(eq(services.id, practitionerServices.serviceId), eq(services.clinicId, clinicId)))
    .innerJoin(
      practitioners,
      and(eq(practitioners.id, practitionerServices.practitionerId), eq(practitioners.clinicId, clinicId)),
    )
    .where(
      and(
        eq(practitionerServices.clinicId, clinicId),
        eq(practitionerServices.serviceId, serviceId),
        eq(practitionerServices.practitionerId, practitionerId),
        eq(services.active, true),
        eq(practitioners.active, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Everything that constrains a practitioner's day between two instants. */
async function practitionerCalendar(clinicId: string, practitionerId: string, from: Date, to: Date) {
  const [hours, off, booked] = await Promise.all([
    db()
      .select({ weekday: workingHours.weekday, start: workingHours.startTime, end: workingHours.endTime })
      .from(workingHours)
      .where(and(eq(workingHours.clinicId, clinicId), eq(workingHours.practitionerId, practitionerId))),
    db()
      .select({ start: timeOff.startsAt, end: timeOff.endsAt })
      .from(timeOff)
      .where(
        and(
          eq(timeOff.clinicId, clinicId),
          or(eq(timeOff.practitionerId, practitionerId), isNull(timeOff.practitionerId)),
          lt(timeOff.startsAt, to),
          gt(timeOff.endsAt, from),
        ),
      ),
    db()
      .select({ start: appointments.startsAt, end: appointments.heldUntil })
      .from(appointments)
      .where(
        and(
          eq(appointments.clinicId, clinicId),
          eq(appointments.practitionerId, practitionerId),
          eq(appointments.status, "booked"),
          lt(appointments.startsAt, to),
          gt(appointments.heldUntil, from),
        ),
      ),
  ]);

  return {
    // Postgres returns time as HH:MM:SS; the engine works in minutes.
    workingHours: hours.map((h) => ({ weekday: h.weekday, start: h.start.slice(0, 5), end: h.end.slice(0, 5) })),
    timeOff: off satisfies Interval[],
    occupied: booked satisfies Interval[],
  };
}

function instantRange(clinic: Clinic, from: CivilDate, to: CivilDate) {
  // A day of padding either side catches time off and appointments that
  // started the evening before or run past midnight.
  return {
    start: zonedToInstant(addDays(from, -1), "00:00", clinic.timeZone),
    end: zonedToInstant(addDays(to, 2), "00:00", clinic.timeZone),
  };
}

export interface AvailabilityRequest {
  serviceId: string;
  practitionerId: string;
  from: CivilDate;
  to: CivilDate;
  now: Date;
}

export async function availabilityFor(clinic: Clinic, req: AvailabilityRequest): Promise<DayAvailability[] | null> {
  const offering = await findOffering(clinic.id, req.serviceId, req.practitionerId);
  if (!offering) return null;

  const range = instantRange(clinic, req.from, req.to);
  const calendar = await practitionerCalendar(clinic.id, req.practitionerId, range.start, range.end);
  return availableSlots(rulesFor(clinic), {
    ...calendar,
    from: req.from,
    to: req.to,
    now: req.now,
    durationMinutes: offering.service.durationMinutes,
    bufferMinutes: offering.service.bufferMinutes,
  });
}

export interface BookingRequest {
  serviceId: string;
  practitionerId: string;
  startsAt: Date;
  patientName: string;
  /** Already normalised to E.164. */
  patientPhone: string;
  patientEmail: string | null;
  locale: "ar" | "en";
  /** Generated when the form was rendered; a resubmission returns the original booking. */
  requestId: string;
}

export type BookingResult =
  | { ok: true; appointment: Appointment; duplicate: boolean }
  | { ok: false; reason: "not_found" | "unavailable" | "taken" };

async function findByRequestId(clinicId: string, requestId: string) {
  const [row] = await db()
    .select()
    .from(appointments)
    .where(and(eq(appointments.clinicId, clinicId), eq(appointments.requestId, requestId)))
    .limit(1);
  return row ?? null;
}

/*
 * There is deliberately no transaction or row lock around check-then-insert.
 * The availability check is for good error messages; the exclusion
 * constraint is the arbiter. Two patients racing for one slot both pass the
 * check, one INSERT wins, the other gets SQLSTATE 23P01 and a "just taken"
 * message. Locking the practitioner row would serialise every booking for
 * that practitioner and still need the constraint as a backstop.
 */
export async function createBooking(clinic: Clinic, req: BookingRequest, now = new Date()): Promise<BookingResult> {
  const previous = await findByRequestId(clinic.id, req.requestId);
  if (previous) return { ok: true, appointment: previous, duplicate: true };

  const offering = await findOffering(clinic.id, req.serviceId, req.practitionerId);
  if (!offering) return { ok: false, reason: "not_found" };

  const { service } = offering;
  const rules = rulesFor(clinic);
  const day = instantToCivil(req.startsAt, clinic.timeZone).date;
  const range = instantRange(clinic, day, day);
  const calendar = await practitionerCalendar(clinic.id, req.practitionerId, range.start, range.end);
  const query = { ...calendar, now, durationMinutes: service.durationMinutes, bufferMinutes: service.bufferMinutes };

  // A double-submitted form races its own twin, and whichever loses (here or
  // at the constraint) should get the twin's booking back, not "taken".
  const takenUnlessDuplicate = async (): Promise<BookingResult> => {
    const first = await findByRequestId(clinic.id, req.requestId);
    return first ? { ok: true, appointment: first, duplicate: true } : { ok: false, reason: "taken" };
  };

  if (!isBookable(rules, query, req.startsAt)) {
    const wouldFitIfFree = isBookable(rules, { ...query, occupied: [] }, req.startsAt);
    return wouldFitIfFree ? takenUnlessDuplicate() : { ok: false, reason: "unavailable" };
  }

  const endsAt = addMinutes(req.startsAt, service.durationMinutes);
  const values = {
    clinicId: clinic.id,
    practitionerId: req.practitionerId,
    serviceId: req.serviceId,
    startsAt: req.startsAt,
    endsAt,
    heldUntil: addMinutes(endsAt, service.bufferMinutes),
    patientName: req.patientName,
    patientPhone: req.patientPhone,
    patientEmail: req.patientEmail,
    locale: req.locale,
    requestId: req.requestId,
  };

  for (let attempt = 1; ; attempt++) {
    try {
      const [appointment] = await db().transaction(async (tx) => {
        // The exclusion check runs after the new row is already in the GiST
        // index, so two conflicting inserts can each wait on the other and
        // deadlock, which Postgres only notices after deadlock_timeout (1s).
        // Queueing bookings per practitioner keeps contention to a few
        // milliseconds; the constraint still decides who gets the slot.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${req.practitionerId}, 0))`);
        return tx
          .insert(appointments)
          .values({ ...values, reference: newReference() })
          .returning();
      });
      log.info("appointment booked", { clinic: clinic.slug, reference: appointment!.reference, attempt });
      return { ok: true, appointment: appointment!, duplicate: false };
    } catch (err) {
      const code = pgErrorCode(err);
      const constraint = pgConstraint(err);

      if (code === "23505" && constraint === "appointments_reference_key" && attempt < 5) continue;

      if (code === "23505" && constraint === "appointments_request_key") {
        const first = await findByRequestId(clinic.id, req.requestId);
        if (first) return { ok: true, appointment: first, duplicate: true };
      }

      if (code === "23P01") {
        log.info("slot taken during booking", { clinic: clinic.slug, practitionerId: req.practitionerId });
        return takenUnlessDuplicate();
      }
      throw err;
    }
  }
}

export async function findAppointment(clinicId: string, appointmentId: string) {
  const [row] = await db()
    .select({ appointment: appointments, service: services, practitioner: practitioners })
    .from(appointments)
    .innerJoin(services, and(eq(services.id, appointments.serviceId), eq(services.clinicId, clinicId)))
    .innerJoin(practitioners, and(eq(practitioners.id, appointments.practitionerId), eq(practitioners.clinicId, clinicId)))
    .where(and(eq(appointments.clinicId, clinicId), eq(appointments.id, appointmentId)))
    .limit(1);
  return row ?? null;
}

export type CancelResult = "cancelled" | "already_cancelled" | "too_late" | "not_found";

/** Patients may cancel until the appointment starts; staff may cancel any time. */
export async function cancelAppointment(
  clinicId: string,
  appointmentId: string,
  by: "patient" | "staff",
  now = new Date(),
): Promise<CancelResult> {
  const conditions = [
    eq(appointments.clinicId, clinicId),
    eq(appointments.id, appointmentId),
    eq(appointments.status, "booked"),
  ];
  if (by === "patient") conditions.push(gt(appointments.startsAt, now));

  const updated = await db()
    .update(appointments)
    .set({ status: "cancelled", cancelledAt: now })
    .where(and(...conditions))
    .returning({ reference: appointments.reference });

  if (updated.length > 0) {
    log.info("appointment cancelled", { reference: updated[0]!.reference, by });
    return "cancelled";
  }

  const [existing] = await db()
    .select({ status: appointments.status })
    .from(appointments)
    .where(and(eq(appointments.clinicId, clinicId), eq(appointments.id, appointmentId)))
    .limit(1);
  if (!existing) return "not_found";
  return existing.status === "cancelled" ? "already_cancelled" : "too_late";
}
