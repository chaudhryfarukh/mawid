import "server-only";
import { and, eq, gt, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { availableSlots, isBookable, type BookingRules, type DayAvailability, type Interval } from "@/lib/availability";
import { newReference } from "@/lib/reference";
import { addDays, addMinutes, instantToCivil, zonedToInstant, type CivilDate } from "@/lib/time";
import { audit, PATIENT, type Actor } from "./audit";
import { db, pgConstraint, pgErrorCode, type Transaction } from "./db";
import { log } from "./log";
import {
  appointments,
  practitioners,
  practitionerServices,
  services,
  timeOff,
  workingHours,
  type Appointment,
  type AppointmentStatus,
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

/**
 * Everything that constrains a practitioner's day between two instants.
 * `movingId` leaves one appointment out of the occupied ranges, so a patient
 * moving it can pick a time that overlaps where it is now.
 */
async function practitionerCalendar(clinicId: string, practitionerId: string, from: Date, to: Date, movingId?: string) {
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
          // Same rule as the exclusion constraint: everything but a cancellation holds the time.
          ne(appointments.status, "cancelled"),
          lt(appointments.startsAt, to),
          gt(appointments.heldUntil, from),
          movingId ? ne(appointments.id, movingId) : undefined,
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

/*
 * The exclusion check runs after the new row is already in the GiST index, so
 * two conflicting writes can each wait on the other and deadlock, which
 * Postgres only notices after deadlock_timeout (1s). Queueing writes per
 * practitioner keeps contention to a few milliseconds; the constraint still
 * decides who gets the slot.
 */
async function lockPractitioner(tx: Transaction, practitionerId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${practitionerId}, 0))`);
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
        await lockPractitioner(tx, req.practitionerId);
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

/** The appointment's length as booked, so a later edit to the service doesn't stretch or shrink it. */
function bookedLength(a: Appointment) {
  return {
    durationMinutes: (a.endsAt.getTime() - a.startsAt.getTime()) / 60_000,
    bufferMinutes: (a.heldUntil.getTime() - a.endsAt.getTime()) / 60_000,
  };
}

/** Times this appointment could move to: same practitioner and length, ignoring its own current slot. */
export async function rescheduleOptions(
  clinic: Clinic,
  appointment: Appointment,
  range: { from: CivilDate; to: CivilDate; now: Date },
): Promise<DayAvailability[] | null> {
  const offering = await findOffering(clinic.id, appointment.serviceId, appointment.practitionerId);
  if (!offering) return null;

  const instants = instantRange(clinic, range.from, range.to);
  const calendar = await practitionerCalendar(clinic.id, appointment.practitionerId, instants.start, instants.end, appointment.id);
  const days = availableSlots(rulesFor(clinic), { ...calendar, ...range, ...bookedLength(appointment) });
  // Offering the current time as a "new" one would only confuse.
  return days.map((d) => ({ ...d, slots: d.slots.filter((s) => s.start.getTime() !== appointment.startsAt.getTime()) }));
}

export type RescheduleResult =
  | { ok: true; appointment: Appointment; changed: boolean }
  | { ok: false; reason: "not_found" | "closed" | "unavailable" | "taken" };

/**
 * Moves a booked appointment to another start with the same practitioner.
 * Rules match cancelling: only while it is booked and has not started.
 */
export async function rescheduleAppointment(
  clinic: Clinic,
  appointmentId: string,
  startsAt: Date,
  now = new Date(),
): Promise<RescheduleResult> {
  const [current] = await db()
    .select()
    .from(appointments)
    .where(and(eq(appointments.clinicId, clinic.id), eq(appointments.id, appointmentId)))
    .limit(1);
  if (!current) return { ok: false, reason: "not_found" };
  if (current.status !== "booked" || current.startsAt <= now) return { ok: false, reason: "closed" };
  // A resubmitted form finds the move already made.
  if (current.startsAt.getTime() === startsAt.getTime()) return { ok: true, appointment: current, changed: false };

  if (!(await findOffering(clinic.id, current.serviceId, current.practitionerId))) return { ok: false, reason: "unavailable" };

  const length = bookedLength(current);
  const day = instantToCivil(startsAt, clinic.timeZone).date;
  const range = instantRange(clinic, day, day);
  const calendar = await practitionerCalendar(clinic.id, current.practitionerId, range.start, range.end, current.id);
  const rules = rulesFor(clinic);
  const query = { ...calendar, now, ...length };
  if (!isBookable(rules, query, startsAt)) {
    return { ok: false, reason: isBookable(rules, { ...query, occupied: [] }, startsAt) ? "taken" : "unavailable" };
  }

  const endsAt = addMinutes(startsAt, length.durationMinutes);
  try {
    const [moved] = await db().transaction(async (tx) => {
      await lockPractitioner(tx, current.practitionerId);
      // One UPDATE releases the old range and claims the new one, so there is
      // no moment where the patient holds both slots or neither. The
      // constraint only compares against other rows, which is why moving
      // into a range that overlaps the old one is fine.
      const rows = await tx
        .update(appointments)
        .set({ startsAt, endsAt, heldUntil: addMinutes(endsAt, length.bufferMinutes), revision: sql`${appointments.revision} + 1` })
        .where(
          and(
            eq(appointments.clinicId, clinic.id),
            eq(appointments.id, appointmentId),
            eq(appointments.status, "booked"),
            gt(appointments.startsAt, now),
          ),
        )
        .returning();
      if (rows[0]) {
        await audit(tx, clinic.id, PATIENT, appointmentId, {
          action: "appointment.rescheduled",
          details: { reference: rows[0].reference, from: current.startsAt.toISOString(), to: startsAt.toISOString() },
        });
      }
      return rows;
    });
    // Cancelled, or the clock passed the start, between the read and the update.
    if (!moved) return { ok: false, reason: "closed" };
    log.info("appointment rescheduled", { clinic: clinic.slug, reference: moved.reference });
    return { ok: true, appointment: moved, changed: true };
  } catch (err) {
    if (pgErrorCode(err) === "23P01") {
      log.info("slot taken during reschedule", { clinic: clinic.slug, practitionerId: current.practitionerId });
      return { ok: false, reason: "taken" };
    }
    throw err;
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
  actor: Actor,
  now = new Date(),
): Promise<CancelResult> {
  const conditions = [
    eq(appointments.clinicId, clinicId),
    eq(appointments.id, appointmentId),
    eq(appointments.status, "booked"),
  ];
  if (actor.kind === "patient") conditions.push(gt(appointments.startsAt, now));

  const updated = await db().transaction(async (tx) => {
    const rows = await tx
      .update(appointments)
      .set({ status: "cancelled", cancelledAt: now })
      .where(and(...conditions))
      .returning({ reference: appointments.reference });
    if (rows[0]) {
      await audit(tx, clinicId, actor, appointmentId, { action: "appointment.cancelled", details: { reference: rows[0].reference } });
    }
    return rows;
  });

  if (updated.length > 0) {
    log.info("appointment cancelled", { reference: updated[0]!.reference, by: actor.kind });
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

export type Attendance = Extract<AppointmentStatus, "booked" | "completed" | "no_show">;
export type AttendanceResult = "updated" | "not_found" | "not_started" | "cancelled";

/**
 * Records whether the patient came, once the appointment has started.
 * "booked" undoes a mistaken mark. None of these change whether the time is
 * held, so the exclusion constraint is not involved.
 */
export async function recordAttendance(
  clinicId: string,
  appointmentId: string,
  status: Attendance,
  actor: Actor,
  now = new Date(),
): Promise<AttendanceResult> {
  const updated = await db().transaction(async (tx) => {
    const rows = await tx
      .update(appointments)
      .set({ status })
      .where(
        and(
          eq(appointments.clinicId, clinicId),
          eq(appointments.id, appointmentId),
          ne(appointments.status, "cancelled"),
          lte(appointments.startsAt, now),
        ),
      )
      .returning({ reference: appointments.reference });
    if (rows[0]) {
      await audit(tx, clinicId, actor, appointmentId, {
        action: "appointment.status_changed",
        details: { reference: rows[0].reference, status },
      });
    }
    return rows;
  });

  if (updated.length > 0) {
    log.info("attendance recorded", { reference: updated[0]!.reference, status });
    return "updated";
  }

  const [existing] = await db()
    .select({ status: appointments.status })
    .from(appointments)
    .where(and(eq(appointments.clinicId, clinicId), eq(appointments.id, appointmentId)))
    .limit(1);
  if (!existing) return "not_found";
  return existing.status === "cancelled" ? "cancelled" : "not_started";
}
