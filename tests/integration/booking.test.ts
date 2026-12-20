import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { availabilityFor, cancelAppointment, createBooking } from "@/server/booking";
import { closeDb, db, pool } from "@/server/db";
import { appointments, timeOff } from "@/server/schema";
import { bookingFor, makeClinic, PATIENT, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
const DAY = "2030-01-06";
const at = (time: string) => zonedToInstant(DAY, time, "Asia/Riyadh");

let f: ClinicFixture;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
});

afterAll(closeDb);

describe("createBooking", () => {
  it("books an offered slot and holds the practitioner for the buffer", async () => {
    const result = await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.appointment.reference).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(result.appointment.endsAt).toEqual(at("10:30"));
    expect(result.appointment.heldUntil).toEqual(at("10:40"));
    expect(result.duplicate).toBe(false);
  });

  it("refuses times outside working hours or off the slot grid", async () => {
    expect(await createBooking(f.clinic, bookingFor(f, at("08:00")), NOW)).toEqual({ ok: false, reason: "unavailable" });
    expect(await createBooking(f.clinic, bookingFor(f, at("10:10")), NOW)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("refuses slots inside time off", async () => {
    await db().insert(timeOff).values({ clinicId: f.clinic.id, practitionerId: null, startsAt: at("09:00"), endsAt: at("12:00") });
    expect(await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("reports a booked slot as taken", async () => {
    await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW);
    expect(await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW)).toEqual({ ok: false, reason: "taken" });
    // 10:30 would end at 11:00 but the first booking's buffer runs to 10:40.
    expect(await createBooking(f.clinic, bookingFor(f, at("10:30")), NOW)).toEqual({ ok: false, reason: "taken" });
    expect((await createBooking(f.clinic, bookingFor(f, at("11:00")), NOW)).ok).toBe(true);
  });

  it("returns the original booking when the same form is submitted twice", async () => {
    const req = bookingFor(f, at("10:00"));
    const first = await createBooking(f.clinic, req, NOW);
    const second = await createBooking(f.clinic, req, NOW);
    expect(second).toMatchObject({ ok: true, duplicate: true });
    if (first.ok && second.ok) expect(second.appointment.id).toBe(first.appointment.id);
  });

  it("frees the slot again once the appointment is cancelled", async () => {
    const first = await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW);
    if (!first.ok) throw new Error("setup booking failed");
    expect(await cancelAppointment(f.clinic.id, first.appointment.id, PATIENT, NOW)).toBe("cancelled");
    expect((await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW)).ok).toBe(true);
  });

  it("removes booked slots from availability", async () => {
    await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW);
    const [day] = (await availabilityFor(f.clinic, {
      serviceId: f.serviceId,
      practitionerId: f.practitionerId,
      from: DAY,
      to: DAY,
      now: NOW,
    }))!;
    const starts = day!.slots.map((s) => s.start.getTime());
    expect(starts).not.toContain(at("10:00").getTime());
    expect(starts).not.toContain(at("09:30").getTime()); // its buffer would run into 10:00
    expect(starts).toContain(at("11:00").getTime());
  });
});

describe("concurrent booking", () => {
  it("lets exactly one of many simultaneous requests win a slot", async () => {
    const attempts = Array.from({ length: 12 }, () => createBooking(f.clinic, bookingFor(f, at("14:00")), NOW));
    const results = await Promise.all(attempts);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "taken")).toHaveLength(11);
    const [{ count }] = (await db().execute(sql`select count(*)::int as count from appointments`)).rows as [{ count: number }];
    expect(count).toBe(1);
  });

  it("lets only one of two overlapping but different starts win", async () => {
    // 14:00 holds until 14:40 and 14:30 starts inside that.
    const results = await Promise.all([
      createBooking(f.clinic, bookingFor(f, at("14:00")), NOW),
      createBooking(f.clinic, bookingFor(f, at("14:30")), NOW),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("collapses a concurrent double-submit into one appointment", async () => {
    const req = bookingFor(f, at("15:00"));
    const results = await Promise.all([createBooking(f.clinic, req, NOW), createBooking(f.clinic, req, NOW)]);
    expect(results.every((r) => r.ok)).toBe(true);
    const ids = new Set(results.map((r) => (r.ok ? r.appointment.id : null)));
    expect(ids.size).toBe(1);
  });

  it("is enforced by the database even when the application check is skipped", async () => {
    // Two separate connections insert the same slot inside open transactions;
    // the second blocks on the first and fails once it commits.
    const insert = (client: import("pg").PoolClient) =>
      client.query(
        `insert into appointments (clinic_id, practitioner_id, service_id, reference, starts_at, ends_at, held_until,
           patient_name, patient_phone, locale, request_id)
         values ($1, $2, $3, $4, $5, $6, $6, 'Race', '+966501234567', 'en', $7)`,
        [f.clinic.id, f.practitionerId, f.serviceId, randomUUID().slice(0, 6), at("16:00"), at("16:30"), randomUUID()],
      );

    const a = await pool().connect();
    const b = await pool().connect();
    try {
      await a.query("begin");
      await b.query("begin");
      await insert(a);
      const second = insert(b).then(
        () => "inserted",
        (err: { code?: string }) => err.code,
      );
      await a.query("commit");
      expect(await second).toBe("23P01");
      await b.query("rollback");
    } finally {
      a.release();
      b.release();
    }
  });
});

describe("cancelAppointment", () => {
  it("lets patients cancel only before the start, and staff at any time", async () => {
    const booked = await createBooking(f.clinic, bookingFor(f, at("10:00")), NOW);
    if (!booked.ok) throw new Error("setup booking failed");
    const afterStart = at("10:05");
    const staff = await staffActor(f.clinic.id);

    expect(await cancelAppointment(f.clinic.id, booked.appointment.id, PATIENT, afterStart)).toBe("too_late");
    expect(await cancelAppointment(f.clinic.id, booked.appointment.id, staff, afterStart)).toBe("cancelled");
    expect(await cancelAppointment(f.clinic.id, booked.appointment.id, staff, afterStart)).toBe("already_cancelled");

    const [row] = await db()
      .select({ status: appointments.status, cancelledAt: appointments.cancelledAt })
      .from(appointments)
      .where(and(eq(appointments.id, booked.appointment.id)));
    expect(row).toEqual({ status: "cancelled", cancelledAt: afterStart });
  });
});
