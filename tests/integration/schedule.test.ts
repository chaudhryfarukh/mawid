import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { cancelAppointment, createBooking } from "@/server/booking";
import { closeDb, db } from "@/server/db";
import { weekSchedule } from "@/server/schedule";
import { practitioners, timeOff, workingHours } from "@/server/schema";
import { bookingFor, makeClinic, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
// Sunday 2030-01-06 to Saturday 2030-01-12.
const WEEK = "2030-01-06";
const riyadh = (date: string, time: string) => zonedToInstant(date, time, "Asia/Riyadh");

let f: ClinicFixture;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
});

afterAll(closeDb);

async function book(date: string, time: string) {
  const result = await createBooking(f.clinic, bookingFor(f, riyadh(date, time)), NOW);
  if (!result.ok) throw new Error(`setup booking failed: ${result.reason}`);
  return result.appointment;
}

describe("weekSchedule", () => {
  it("returns seven clinic-local days with each day's own hours and bookings", async () => {
    await db().delete(workingHours);
    await db().insert(workingHours).values([
      { clinicId: f.clinic.id, practitionerId: f.practitionerId, weekday: 0, startTime: "09:00", endTime: "13:00" },
      { clinicId: f.clinic.id, practitionerId: f.practitionerId, weekday: 0, startTime: "16:00", endTime: "21:00" },
      { clinicId: f.clinic.id, practitionerId: f.practitionerId, weekday: 2, startTime: "10:00", endTime: "14:00" },
    ]);
    const sunday = await book("2030-01-06", "10:00");
    const tuesday = await book("2030-01-08", "11:00");

    const week = await weekSchedule(f.clinic, WEEK, f.practitionerId);
    expect(week.days.map((d) => d.date)).toEqual([
      "2030-01-06", "2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12",
    ]);
    expect(week.days[0]!.hours).toEqual([
      { start: "09:00", end: "13:00" },
      { start: "16:00", end: "21:00" },
    ]);
    expect(week.days[1]!.hours).toEqual([]);
    expect(week.days[0]!.appointments.map((a) => a.id)).toEqual([sunday.id]);
    expect(week.days[2]!.appointments.map((a) => a.id)).toEqual([tuesday.id]);
  });

  it("shows time off spanning several days on each of them, and clinic-wide closures too", async () => {
    await db().insert(timeOff).values([
      { clinicId: f.clinic.id, practitionerId: f.practitionerId, startsAt: riyadh("2030-01-07", "12:00"), endsAt: riyadh("2030-01-09", "12:00") },
      { clinicId: f.clinic.id, practitionerId: null, startsAt: riyadh("2030-01-11", "00:00"), endsAt: riyadh("2030-01-12", "00:00") },
    ]);
    const week = await weekSchedule(f.clinic, WEEK, f.practitionerId);
    expect(week.days.map((d) => d.timeOff.length)).toEqual([0, 1, 1, 1, 0, 1, 0]);
  });

  it("leaves cancelled appointments out", async () => {
    const a = await book("2030-01-06", "10:00");
    await cancelAppointment(f.clinic.id, a.id, await staffActor(f.clinic.id), NOW);
    const week = await weekSchedule(f.clinic, WEEK, f.practitionerId);
    expect(week.days[0]!.appointments).toEqual([]);
  });

  it("falls back to the first active practitioner for an unknown or foreign id", async () => {
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    // Sorts first by name, but is not taking appointments.
    const [retired] = await db()
      .insert(practitioners)
      .values({ clinicId: f.clinic.id, nameEn: "Dr. Aaron Retired", nameAr: "د. هارون", active: false })
      .returning();

    const foreign = await weekSchedule(f.clinic, WEEK, other.practitionerId);
    expect(foreign.practitioner?.id).toBe(f.practitionerId);
    expect(foreign.practitioners.map((p) => p.id)).toEqual([retired!.id, f.practitionerId]);
    expect((await weekSchedule(f.clinic, WEEK, "not-a-uuid")).practitioner?.id).toBe(f.practitionerId);
    // Asked for by id, an inactive practitioner's week is still viewable.
    expect((await weekSchedule(f.clinic, WEEK, retired!.id)).practitioner?.id).toBe(retired!.id);
  });
});
