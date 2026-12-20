import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { recentActivity, type Actor } from "@/server/audit";
import { cancelAppointment, createBooking, recordAttendance, rescheduleAppointment } from "@/server/booking";
import { addTimeOff, deleteTimeOff, updateBookingRules } from "@/server/catalog";
import { closeDb, db, pgErrorCode } from "@/server/db";
import { appointments, auditLog, clinics, staff, type Appointment } from "@/server/schema";
import { bookingFor, makeClinic, PATIENT, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const DAY = "2030-01-06";
const NOW = new Date("2030-01-01T00:00:00Z");
const at = (time: string, day = DAY) => zonedToInstant(day, time, "Asia/Riyadh");

let f: ClinicFixture;
let desk: Actor;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
  desk = await staffActor(f.clinic.id, "Nada Al-Saleh");
});

afterAll(closeDb);

async function book(time: string): Promise<Appointment> {
  const result = await createBooking(f.clinic, bookingFor(f, at(time)), NOW);
  if (!result.ok) throw new Error(`setup booking failed: ${result.reason}`);
  return result.appointment;
}

describe("audit log", () => {
  it("records who cancelled, staff by name and patients by kind", async () => {
    const first = await book("10:00");
    const second = await book("11:00");
    await cancelAppointment(f.clinic.id, first.id, desk, NOW);
    await cancelAppointment(f.clinic.id, second.id, PATIENT, NOW);

    const [byPatient, byStaff] = await recentActivity(f.clinic.id);
    expect(byStaff).toMatchObject({
      actorKind: "staff",
      actorName: "Nada Al-Saleh",
      subjectId: first.id,
      entry: { action: "appointment.cancelled", details: { reference: first.reference } },
    });
    expect(byPatient).toMatchObject({ actorKind: "patient", staffId: null, actorName: "", subjectId: second.id });
  });

  it("records a patient's move with both times", async () => {
    const a = await book("10:00");
    const moved = await rescheduleAppointment(f.clinic, a.id, at("14:00"), NOW);
    expect(moved.ok).toBe(true);

    const [entry] = await recentActivity(f.clinic.id);
    expect(entry!.entry).toEqual({
      action: "appointment.rescheduled",
      details: { reference: a.reference, from: at("10:00").toISOString(), to: at("14:00").toISOString() },
    });
  });

  it("writes nothing when the change is refused or changes nothing", async () => {
    const a = await book("10:00");
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    const foreignDesk = await staffActor(other.clinic.id);

    expect(await cancelAppointment(other.clinic.id, a.id, foreignDesk, NOW)).toBe("not_found");
    expect(await recordAttendance(f.clinic.id, a.id, "completed", desk, NOW)).toBe("not_started");
    expect((await rescheduleAppointment(f.clinic, a.id, at("10:00"), NOW)).ok).toBe(true);
    expect(await deleteTimeOff(f.clinic.id, randomUUID(), desk)).toBe(false);

    expect(await recentActivity(f.clinic.id)).toEqual([]);
    expect(await recentActivity(other.clinic.id)).toEqual([]);
  });

  it("rolls the change back if its entry cannot be written", async () => {
    const a = await book("10:00");
    // An actor whose account doesn't exist fails the foreign key on insert.
    const ghost: Actor = { kind: "staff", staffId: randomUUID(), name: "Nobody" };

    const error = await cancelAppointment(f.clinic.id, a.id, ghost, NOW).catch((e: unknown) => e);
    expect(pgErrorCode(error)).toBe("23503");
    const [row] = await db().select().from(appointments).where(eq(appointments.id, a.id));
    expect(row!.status).toBe("booked");

    await expect(updateBookingRules(f.clinic.id, { slotIntervalMinutes: 5, minNoticeMinutes: 0, maxAdvanceDays: 1 }, ghost)).rejects.toThrow();
    const [clinic] = await db().select().from(clinics).where(eq(clinics.id, f.clinic.id));
    expect(clinic!.slotIntervalMinutes).toBe(30);
  });

  it("keeps the actor's name after their account is removed", async () => {
    await addTimeOff(f.clinic.id, { practitionerId: f.practitionerId, startsAt: at("09:00"), endsAt: at("12:00"), reason: "Conference" }, desk);
    if (desk.kind !== "staff") throw new Error("expected a staff actor");
    await db().delete(staff).where(eq(staff.id, desk.staffId));

    const [entry] = await recentActivity(f.clinic.id);
    expect(entry).toMatchObject({ staffId: null, actorName: "Nada Al-Saleh" });
    expect(entry!.entry).toEqual({
      action: "time_off.added",
      details: {
        practitioner: { en: "Dr. Lina Haddad", ar: "د. لينا حداد" },
        from: at("09:00").toISOString(),
        to: at("12:00").toISOString(),
        reason: "Conference",
      },
    });
  });

  it("lists only the clinic's own entries, newest first, up to the limit", async () => {
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    await updateBookingRules(other.clinic.id, { slotIntervalMinutes: 15, minNoticeMinutes: 60, maxAdvanceDays: 30 }, await staffActor(other.clinic.id));
    for (const minutes of [5, 10, 15]) {
      await updateBookingRules(f.clinic.id, { slotIntervalMinutes: minutes, minNoticeMinutes: 0, maxAdvanceDays: 60 }, desk);
    }

    const rows = await recentActivity(f.clinic.id, 2);
    expect(rows.map((r) => r.entry.details)).toEqual([
      { slotIntervalMinutes: 15, minNoticeMinutes: 0, maxAdvanceDays: 60 },
      { slotIntervalMinutes: 10, minNoticeMinutes: 0, maxAdvanceDays: 60 },
    ]);
    expect(await db().select().from(auditLog)).toHaveLength(4);
  });
});
