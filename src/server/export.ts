import "server-only";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { textCell, toCsv } from "@/lib/csv";
import { formatPhone } from "@/lib/phone";
import { addDays, instantToCivil, zonedToInstant, type CivilDate } from "@/lib/time";
import { audit, type Actor } from "./audit";
import { db } from "./db";
import { appointments, practitioners, services, type Clinic } from "./schema";

/** Every appointment starting on the given clinic-local days, cancellations included. */
export function appointmentsStartingBetween(clinic: Clinic, from: CivilDate, to: CivilDate) {
  return db()
    .select({
      reference: appointments.reference,
      status: appointments.status,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      createdAt: appointments.createdAt,
      patientName: appointments.patientName,
      patientPhone: appointments.patientPhone,
      patientEmail: appointments.patientEmail,
      serviceEn: services.nameEn,
      serviceAr: services.nameAr,
      practitionerEn: practitioners.nameEn,
      practitionerAr: practitioners.nameAr,
    })
    .from(appointments)
    .innerJoin(services, and(eq(services.id, appointments.serviceId), eq(services.clinicId, clinic.id)))
    .innerJoin(practitioners, and(eq(practitioners.id, appointments.practitionerId), eq(practitioners.clinicId, clinic.id)))
    .where(
      and(
        eq(appointments.clinicId, clinic.id),
        gte(appointments.startsAt, zonedToInstant(from, "00:00", clinic.timeZone)),
        lt(appointments.startsAt, zonedToInstant(addDays(to, 1), "00:00", clinic.timeZone)),
      ),
    )
    .orderBy(asc(appointments.startsAt), asc(appointments.reference));
}

/**
 * The appointments as a spreadsheet, in the staff member's language, with
 * dates and times in clinic time written the way spreadsheets parse them.
 * The export is logged before it is returned: patient contact details
 * leaving the system is exactly what an owner wants a record of.
 */
export async function exportAppointments(
  clinic: Clinic,
  range: { from: CivilDate; to: CivilDate },
  actor: Actor,
  locale: Locale,
  m: Messages,
): Promise<{ csv: string; count: number }> {
  const rows = await appointmentsStartingBetween(clinic, range.from, range.to);
  const ar = locale === "ar";
  const local = (instant: Date) => instantToCivil(instant, clinic.timeZone);
  const c = m.export.columns;

  const csv = toCsv([
    [c.reference, c.date, c.start, c.end, c.status, c.service, c.practitioner, c.patient, c.phone, c.email, c.bookedAt],
    ...rows.map((r) => {
      const start = local(r.startsAt);
      const booked = local(r.createdAt);
      return [
        r.reference,
        start.date,
        start.time,
        local(r.endsAt).time,
        m.status[r.status],
        textCell(ar ? r.serviceAr : r.serviceEn),
        textCell(ar ? r.practitionerAr : r.practitionerEn),
        textCell(r.patientName),
        // Spaced international format, so spreadsheets keep it as text rather than a number.
        formatPhone(r.patientPhone),
        textCell(r.patientEmail ?? ""),
        `${booked.date} ${booked.time}`,
      ];
    }),
  ]);

  await audit(db(), clinic.id, actor, null, { action: "appointments.exported", details: { ...range, count: rows.length } });
  return { csv, count: rows.length };
}
