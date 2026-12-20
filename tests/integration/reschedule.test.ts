import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { cancelAppointment, createBooking, rescheduleAppointment, rescheduleOptions } from "@/server/booking";
import { closeDb, db } from "@/server/db";
import { appointments, services, type Appointment } from "@/server/schema";
import { bookingFor, makeClinic, PATIENT, resetDb, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
const DAY = "2030-01-06";
const at = (time: string) => zonedToInstant(DAY, time, "Asia/Riyadh");

let f: ClinicFixture;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
});

afterAll(closeDb);

async function book(time: string, phone = "+966501234567"): Promise<Appointment> {
  const result = await createBooking(f.clinic, bookingFor(f, at(time), { patientPhone: phone }), NOW);
  if (!result.ok) throw new Error(`setup booking at ${time} failed: ${result.reason}`);
  return result.appointment;
}

async function reload(id: string) {
  const [row] = await db().select().from(appointments).where(eq(appointments.id, id));
  return row!;
}

describe("rescheduleAppointment", () => {
  it("moves the appointment and keeps its id, reference and link", async () => {
    const original = await book("10:00");
    const result = await rescheduleAppointment(f.clinic, original.id, at("14:00"), NOW);

    expect(result).toMatchObject({ ok: true, changed: true });
    const row = await reload(original.id);
    expect(row.reference).toBe(original.reference);
    expect(row.startsAt).toEqual(at("14:00"));
    expect(row.endsAt).toEqual(at("14:30"));
    expect(row.heldUntil).toEqual(at("14:40"));
  });

  it("releases the old slot for someone else", async () => {
    const original = await book("10:00");
    await rescheduleAppointment(f.clinic, original.id, at("14:00"), NOW);
    expect((await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW)).ok).toBe(true);
  });

  it("can move into a range that overlaps its own current one", async () => {
    // 10:00 holds until 10:40; 10:30 would collide with any other booking.
    const original = await book("10:00");
    const result = await rescheduleAppointment(f.clinic, original.id, at("10:30"), NOW);
    expect(result).toMatchObject({ ok: true, changed: true });
    expect((await reload(original.id)).startsAt).toEqual(at("10:30"));
  });

  it("refuses a slot someone else holds and leaves the booking where it was", async () => {
    const mine = await book("10:00");
    await book("14:00", "+966507654321");

    expect(await rescheduleAppointment(f.clinic, mine.id, at("14:00"), NOW)).toEqual({ ok: false, reason: "taken" });
    expect((await reload(mine.id)).startsAt).toEqual(at("10:00"));
  });

  it("refuses times the practitioner does not offer", async () => {
    const mine = await book("10:00");
    expect(await rescheduleAppointment(f.clinic, mine.id, at("18:00"), NOW)).toEqual({ ok: false, reason: "unavailable" });
    expect(await rescheduleAppointment(f.clinic, mine.id, at("11:10"), NOW)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("is closed once the appointment is cancelled or has started", async () => {
    const started = await book("10:00");
    expect(await rescheduleAppointment(f.clinic, started.id, at("14:00"), at("10:05"))).toEqual({ ok: false, reason: "closed" });

    const cancelled = await book("12:00");
    await cancelAppointment(f.clinic.id, cancelled.id, PATIENT, NOW);
    expect(await rescheduleAppointment(f.clinic, cancelled.id, at("14:00"), NOW)).toEqual({ ok: false, reason: "closed" });
  });

  it("treats a resubmitted move as done", async () => {
    const mine = await book("10:00");
    await rescheduleAppointment(f.clinic, mine.id, at("14:00"), NOW);
    expect(await rescheduleAppointment(f.clinic, mine.id, at("14:00"), NOW)).toMatchObject({ ok: true, changed: false });
  });

  it("keeps the length the patient booked when the service has since changed", async () => {
    const mine = await book("10:00");
    await db().update(services).set({ durationMinutes: 60, bufferMinutes: 0 }).where(eq(services.id, f.serviceId));

    await rescheduleAppointment(f.clinic, mine.id, at("14:00"), NOW);
    const row = await reload(mine.id);
    expect(row.endsAt).toEqual(at("14:30"));
    expect(row.heldUntil).toEqual(at("14:40"));
  });

  it("does not move another clinic's appointment", async () => {
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    const mine = await book("10:00");
    expect(await rescheduleAppointment(other.clinic, mine.id, at("14:00"), NOW)).toEqual({ ok: false, reason: "not_found" });
  });

  it("lets exactly one of two patients move into the same free slot", async () => {
    const a = await book("10:00");
    const b = await book("11:00", "+966507654321");
    const results = await Promise.all([
      rescheduleAppointment(f.clinic, a.id, at("15:00"), NOW),
      rescheduleAppointment(f.clinic, b.id, at("15:00"), NOW),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "taken")).toHaveLength(1);
    const starts = [(await reload(a.id)).startsAt, (await reload(b.id)).startsAt].map((d) => d.getTime());
    expect(starts.filter((t) => t === at("15:00").getTime())).toHaveLength(1);
  });

  it("races a new booking for the same slot without double booking", async () => {
    const mine = await book("10:00");
    const results = await Promise.all([
      rescheduleAppointment(f.clinic, mine.id, at("15:00"), NOW),
      createBooking(f.clinic, bookingFor(f, at("15:00"), { patientPhone: "+966507654321" }), NOW),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe("rescheduleOptions", () => {
  it("offers times around the current slot but not the current start itself", async () => {
    const mine = await book("10:00");
    await book("12:00", "+966507654321");

    const [day] = (await rescheduleOptions(f.clinic, mine, { from: DAY, to: DAY, now: NOW }))!;
    const starts = day!.slots.map((s) => s.start.getTime());
    expect(starts).not.toContain(at("10:00").getTime());
    expect(starts).toContain(at("10:30").getTime());
    expect(starts).not.toContain(at("12:00").getTime());
    expect(starts).not.toContain(at("11:30").getTime()); // its buffer would run into 12:00
  });
});
