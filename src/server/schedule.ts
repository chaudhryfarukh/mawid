import "server-only";
import { and, asc, eq, gt, lt } from "drizzle-orm";
import { addDays, weekdayOf, zonedToInstant, type CivilDate } from "@/lib/time";
import { db } from "./db";
import { appointments, practitioners, services, timeOff, workingHours, type Clinic } from "./schema";

/**
 * One clinic-local day for the staff calendar: who works when, and what is
 * booked. `appointments` includes cancellations for the agenda's filter;
 * the practitioner columns only show what still holds time.
 */
export async function daySchedule(clinic: Clinic, date: CivilDate) {
  const dayStart = zonedToInstant(date, "00:00", clinic.timeZone);
  const dayEnd = zonedToInstant(addDays(date, 1), "00:00", clinic.timeZone);
  const clinicId = clinic.id;

  const [people, hours, off, visits] = await Promise.all([
    db()
      .select({ id: practitioners.id, nameEn: practitioners.nameEn, nameAr: practitioners.nameAr, active: practitioners.active })
      .from(practitioners)
      .where(eq(practitioners.clinicId, clinicId))
      .orderBy(asc(practitioners.nameEn)),
    db()
      .select({ practitionerId: workingHours.practitionerId, start: workingHours.startTime, end: workingHours.endTime })
      .from(workingHours)
      .where(and(eq(workingHours.clinicId, clinicId), eq(workingHours.weekday, weekdayOf(date))))
      .orderBy(asc(workingHours.startTime)),
    db()
      .select({ id: timeOff.id, practitionerId: timeOff.practitionerId, start: timeOff.startsAt, end: timeOff.endsAt, reason: timeOff.reason })
      .from(timeOff)
      .where(and(eq(timeOff.clinicId, clinicId), lt(timeOff.startsAt, dayEnd), gt(timeOff.endsAt, dayStart))),
    db()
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
          lt(appointments.startsAt, dayEnd),
          gt(appointments.endsAt, dayStart),
        ),
      )
      .orderBy(asc(appointments.startsAt)),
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
