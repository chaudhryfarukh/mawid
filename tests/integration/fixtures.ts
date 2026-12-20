import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { hashPassword } from "@/server/auth";
import { db } from "@/server/db";
import {
  clinics,
  practitioners,
  practitionerServices,
  services,
  staff,
  workingHours,
  type Clinic,
} from "@/server/schema";
import type { Actor } from "@/server/audit";
import type { BookingRequest } from "@/server/booking";

export { PATIENT } from "@/server/audit";

export async function resetDb() {
  await db().execute(sql`
    truncate table appointments, time_off, working_hours, practitioner_services,
      services, practitioners, audit_log, sessions, staff, clinics, rate_limits restart identity cascade
  `);
}

export interface ClinicFixture {
  clinic: Clinic;
  practitionerId: string;
  serviceId: string;
}

/** A clinic open 09:00-17:00 every day, one practitioner, one 30+10 minute service. */
export async function makeClinic(slug: string, timeZone = "Asia/Riyadh", country = "SA"): Promise<ClinicFixture> {
  const [clinic] = await db()
    .insert(clinics)
    .values({
      slug,
      nameEn: `Clinic ${slug}`,
      nameAr: `عيادة ${slug}`,
      timeZone,
      country,
      currency: country === "CA" ? "CAD" : "SAR",
      slotIntervalMinutes: 30,
      minNoticeMinutes: 0,
      maxAdvanceDays: 60,
    })
    .returning();
  const [practitioner] = await db()
    .insert(practitioners)
    .values({ clinicId: clinic!.id, nameEn: "Dr. Lina Haddad", nameAr: "د. لينا حداد" })
    .returning();
  const [service] = await db()
    .insert(services)
    .values({ clinicId: clinic!.id, nameEn: "Checkup", nameAr: "فحص", durationMinutes: 30, bufferMinutes: 10, priceMinor: 20000 })
    .returning();
  await db()
    .insert(practitionerServices)
    .values({ clinicId: clinic!.id, practitionerId: practitioner!.id, serviceId: service!.id });
  await db()
    .insert(workingHours)
    .values(
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        clinicId: clinic!.id,
        practitionerId: practitioner!.id,
        weekday,
        startTime: "09:00",
        endTime: "17:00",
      })),
    );
  return { clinic: clinic!, practitionerId: practitioner!.id, serviceId: service!.id };
}

export async function makeStaff(clinicId: string, email: string, password: string, role: "owner" | "staff" = "owner") {
  const [row] = await db()
    .insert(staff)
    .values({ clinicId, email, name: "Nada Al-Saleh", passwordHash: await hashPassword(password), role })
    .returning();
  return row!;
}

/** A front-desk account to act as. The hash is a placeholder; this account never signs in. */
export async function staffActor(clinicId: string, name = "Majed Al-Otaibi"): Promise<Actor> {
  const [row] = await db()
    .insert(staff)
    .values({ clinicId, email: `${randomUUID()}@clinic.example`, name, passwordHash: "unused", role: "staff" })
    .returning();
  return { kind: "staff", staffId: row!.id, name: row!.name };
}

export function bookingFor(f: ClinicFixture, startsAt: Date, overrides: Partial<BookingRequest> = {}): BookingRequest {
  return {
    serviceId: f.serviceId,
    practitionerId: f.practitionerId,
    startsAt,
    patientName: "Noura Al-Otaibi",
    patientPhone: "+966501234567",
    patientEmail: null,
    locale: "ar",
    requestId: randomUUID(),
    ...overrides,
  };
}
