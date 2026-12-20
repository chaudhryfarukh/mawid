import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { availabilityFor, cancelAppointment, createBooking, recordAttendance } from "@/server/booking";
import { closeDb, db, pgErrorCode } from "@/server/db";
import { daySchedule } from "@/server/schedule";
import { appointments, type Appointment } from "@/server/schema";
import type { Actor } from "@/server/audit";
import { bookingFor, makeClinic, PATIENT, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const DAY = "2030-01-06";
const BOOKED_AT = new Date("2030-01-01T00:00:00Z");
const at = (time: string) => zonedToInstant(DAY, time, "Asia/Riyadh");

let f: ClinicFixture;
let nada: Actor;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
  nada = await staffActor(f.clinic.id, "Nada Al-Saleh");
});

afterAll(closeDb);

async function book(time: string): Promise<Appointment> {
  const result = await createBooking(f.clinic, bookingFor(f, at(time)), BOOKED_AT);
  if (!result.ok) throw new Error(`setup booking failed: ${result.reason}`);
  return result.appointment;
}

const statusOf = async (id: string) => (await db().select().from(appointments).where(eq(appointments.id, id)))[0]!.status;

describe("recordAttendance", () => {
  it("marks a started appointment completed or no-show, and can undo it", async () => {
    const a = await book("10:00");
    const during = at("10:10");

    expect(await recordAttendance(f.clinic.id, a.id, "completed", nada, during)).toBe("updated");
    expect(await statusOf(a.id)).toBe("completed");
    expect(await recordAttendance(f.clinic.id, a.id, "no_show", nada, during)).toBe("updated");
    expect(await statusOf(a.id)).toBe("no_show");
    expect(await recordAttendance(f.clinic.id, a.id, "booked", nada, during)).toBe("updated");
    expect(await statusOf(a.id)).toBe("booked");
  });

  it("refuses before the appointment starts", async () => {
    const a = await book("10:00");
    expect(await recordAttendance(f.clinic.id, a.id, "no_show", nada, at("09:59"))).toBe("not_started");
    expect(await statusOf(a.id)).toBe("booked");
  });

  it("leaves cancelled appointments alone", async () => {
    const a = await book("10:00");
    await cancelAppointment(f.clinic.id, a.id, PATIENT, BOOKED_AT);
    expect(await recordAttendance(f.clinic.id, a.id, "completed", nada, at("10:10"))).toBe("cancelled");
    expect(await statusOf(a.id)).toBe("cancelled");
  });

  it("does not touch another clinic's appointment", async () => {
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    const a = await book("10:00");
    expect(await recordAttendance(other.clinic.id, a.id, "completed", nada, at("10:10"))).toBe("not_found");
  });
});

describe("a completed or no-show visit still holds its time", () => {
  it("is not offered again and cannot be booked over", async () => {
    const a = await book("10:00");
    // Marked completed ten minutes in; the rest of the half hour is still the practitioner's.
    await recordAttendance(f.clinic.id, a.id, "completed", nada, at("10:10"));

    const [day] = (await availabilityFor(f.clinic, {
      serviceId: f.serviceId,
      practitionerId: f.practitionerId,
      from: DAY,
      to: DAY,
      now: BOOKED_AT,
    }))!;
    expect(day!.slots.map((s) => s.start.getTime())).not.toContain(at("10:00").getTime());
    expect(await createBooking(f.clinic, bookingFor(f, at("10:00")), BOOKED_AT)).toEqual({ ok: false, reason: "taken" });
  });

  it("is enforced by the exclusion constraint itself", async () => {
    const a = await book("10:00");
    await recordAttendance(f.clinic.id, a.id, "no_show", nada, at("10:10"));

    const insert = db()
      .insert(appointments)
      .values({
        clinicId: f.clinic.id,
        practitionerId: f.practitionerId,
        serviceId: f.serviceId,
        reference: "RAW001",
        startsAt: at("10:15"),
        endsAt: at("10:45"),
        heldUntil: at("10:45"),
        patientName: "Raw insert",
        patientPhone: "+966501234567",
        locale: "en",
        requestId: randomUUID(),
      });
    expect(await insert.then(() => "inserted", pgErrorCode)).toBe("23P01");
  });
});

describe("daySchedule", () => {
  it("lists cancellations for the agenda but keeps them off the practitioner's column", async () => {
    const kept = await book("10:00");
    const dropped = await book("12:00");
    await cancelAppointment(f.clinic.id, dropped.id, nada, BOOKED_AT);
    await recordAttendance(f.clinic.id, kept.id, "completed", nada, at("10:10"));

    const schedule = await daySchedule(f.clinic, DAY);
    expect(schedule.appointments.map((a) => [a.id, a.status])).toEqual([
      [kept.id, "completed"],
      [dropped.id, "cancelled"],
    ]);
    expect(schedule.columns[0]!.appointments.map((a) => a.id)).toEqual([kept.id]);
  });
});
