import "server-only";
import { and, asc, eq, gt, isNull, lt, or } from "drizzle-orm";
import { addDays, weekdayOf, zonedToInstant, type CivilDate } from "@/lib/time";
import { db } from "./db";
import { appointments, practitioners, services, timeOff, workingHours, type Clinic } from "./schema";

const dayBounds = (clinic: Clinic, date: CivilDate) => ({
  dayStart: zonedToInstant(date, "00:00", clinic.timeZone),
  dayEnd: zonedToInstant(addDays(date, 1), "00:00", clinic.timeZone),
});

const overlapping = (start: Date, end: Date) => (a: { start: Date; end: Date }) => a.start < end && a.end > start;

function listPeople(clinicId: string) {
  return db()
    .select({ id: practitioners.id, nameEn: practitioners.nameEn, nameAr: practitioners.nameAr, active: practitioners.active })
    .from(practitioners)
    .where(eq(practitioners.clinicId, clinicId))
    .orderBy(asc(practitioners.nameEn));
}

function visitsBetween(clinicId: string, start: Date, end: Date, practitionerId?: string) {
  return db()
    .select({
      id: appointments.id,
      reference: appointments.reference,
      status: appointments.status,
      practitionerId: appointments.practitionerId,
      start: appointments.startsAt,
      end: appointments.endsAt,
      patientName: appointments.patientName,
      patientPhone: appointments.patientPhone,
      serviceEn: services.nameEn,
      serviceAr: services.nameAr,
    })
    .from(appointments)
    .innerJoin(services, and(eq(services.id, appointments.serviceId), eq(services.clinicId, clinicId)))
    .where(
      and(
        eq(appointments.clinicId, clinicId),
        practitionerId ? eq(appointments.practitionerId, practitionerId) : undefined,
        lt(appointments.startsAt, end),
        gt(appointments.endsAt, start),
      ),
    )
    .orderBy(asc(appointments.startsAt));
}

function timeOffBetween(clinicId: string, start: Date, end: Date, practitionerId?: string) {
  return db()
    .select({ id: timeOff.id, practitionerId: timeOff.practitionerId, start: timeOff.startsAt, end: timeOff.endsAt, reason: timeOff.reason })
    .from(timeOff)
    .where(
      and(
        eq(timeOff.clinicId, clinicId),
        practitionerId ? or(eq(timeOff.practitionerId, practitionerId), isNull(timeOff.practitionerId)) : undefined,
        lt(timeOff.startsAt, end),
        gt(timeOff.endsAt, start),
      ),
    );
}

/**
 * One clinic-local day for the staff calendar: who works when, and what is
 * booked. `appointments` includes cancellations for the agenda's filter;
 * the practitioner columns only show what still holds time.
 */
export async function daySchedule(clinic: Clinic, date: CivilDate) {
  const { dayStart, dayEnd } = dayBounds(clinic, date);
  const clinicId = clinic.id;

  const [people, hours, off, visits] = await Promise.all([
    listPeople(clinicId),
    db()
      .select({ practitionerId: workingHours.practitionerId, start: workingHours.startTime, end: workingHours.endTime })
      .from(workingHours)
      .where(and(eq(workingHours.clinicId, clinicId), eq(workingHours.weekday, weekdayOf(date))))
      .orderBy(asc(workingHours.startTime)),
    timeOffBetween(clinicId, dayStart, dayEnd),
    visitsBetween(clinicId, dayStart, dayEnd),
  ]);

  const held = visits.filter((a) => a.status !== "cancelled");
  const columns = people
    .map((p) => ({
      ...p,
      hours: hours.filter((h) => h.practitionerId === p.id).map((h) => ({ start: h.start.slice(0, 5), end: h.end.slice(0, 5) })),
      timeOff: off.filter((t) => t.practitionerId === p.id || t.practitionerId === null),
      appointments: held.filter((a) => a.practitionerId === p.id),
    }))
    // Inactive practitioners only appear if they still have bookings that day.
    .filter((p) => p.active || p.appointments.length > 0);

  return { date, dayStart, dayEnd, columns, practitioners: people, appointments: visits };
}

/**
 * Seven days for one practitioner, starting at `from`. Without a valid
 * `practitionerId` it picks the first active practitioner, so the page has
 * something to show. Cancelled appointments are left out.
 */
export async function weekSchedule(clinic: Clinic, from: CivilDate, practitionerId: string | undefined) {
  const people = await listPeople(clinic.id);
  const practitioner = people.find((p) => p.id === practitionerId) ?? people.find((p) => p.active);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  if (!practitioner) return { from, practitioners: people, practitioner: null, days: [] };

  const start = dayBounds(clinic, from).dayStart;
  const end = dayBounds(clinic, dates[6]!).dayEnd;
  const [hours, off, visits] = await Promise.all([
    db()
      .select({ weekday: workingHours.weekday, start: workingHours.startTime, end: workingHours.endTime })
      .from(workingHours)
      .where(and(eq(workingHours.clinicId, clinic.id), eq(workingHours.practitionerId, practitioner.id)))
      .orderBy(asc(workingHours.startTime)),
    timeOffBetween(clinic.id, start, end, practitioner.id),
    visitsBetween(clinic.id, start, end, practitioner.id),
  ]);
  const held = visits.filter((a) => a.status !== "cancelled");

  const days = dates.map((date) => {
    const { dayStart, dayEnd } = dayBounds(clinic, date);
    return {
      date,
      dayStart,
      dayEnd,
      hours: hours.filter((h) => h.weekday === weekdayOf(date)).map((h) => ({ start: h.start.slice(0, 5), end: h.end.slice(0, 5) })),
      timeOff: off.filter(overlapping(dayStart, dayEnd)),
      appointments: held.filter(overlapping(dayStart, dayEnd)),
    };
  });
  return { from, practitioners: people, practitioner, days };
}
