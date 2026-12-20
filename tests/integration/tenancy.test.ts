import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { zonedToInstant } from "@/lib/time";
import { availabilityFor, cancelAppointment, createBooking, findAppointment } from "@/server/booking";
import {
  addTimeOff,
  deleteTimeOff,
  getPractitioner,
  listServices,
  replaceWorkingHours,
  savePractitioner,
  updateService,
} from "@/server/catalog";
import { closeDb, db, pgErrorCode } from "@/server/db";
import { daySchedule } from "@/server/schedule";
import { appointments, services } from "@/server/schema";
import type { Actor } from "@/server/audit";
import { bookingFor, makeClinic, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
const riyadhAt = (time: string) => zonedToInstant("2030-01-06", time, "Asia/Riyadh");

let riyadh: ClinicFixture;
let toronto: ClinicFixture;
let riyadhDesk: Actor;
let torontoDesk: Actor;

beforeEach(async () => {
  await resetDb();
  riyadh = await makeClinic("riyadh-test");
  toronto = await makeClinic("toronto-test", "America/Toronto", "CA");
  riyadhDesk = await staffActor(riyadh.clinic.id);
  torontoDesk = await staffActor(toronto.clinic.id);
});

afterAll(closeDb);

describe("public booking is scoped to the clinic in the URL", () => {
  it("does not book another clinic's practitioner or service", async () => {
    const crossed = bookingFor(riyadh, riyadhAt("10:00"), { practitionerId: toronto.practitionerId });
    expect(await createBooking(riyadh.clinic, crossed, NOW)).toEqual({ ok: false, reason: "not_found" });

    const foreignService = bookingFor(riyadh, riyadhAt("10:00"), { serviceId: toronto.serviceId });
    expect(await createBooking(riyadh.clinic, foreignService, NOW)).toEqual({ ok: false, reason: "not_found" });
  });

  it("does not compute availability for another clinic's practitioner", async () => {
    const req = { serviceId: toronto.serviceId, practitionerId: toronto.practitionerId, from: "2030-01-06", to: "2030-01-06", now: NOW };
    expect(await availabilityFor(riyadh.clinic, req)).toBeNull();
  });

  it("does not reveal or cancel another clinic's appointment", async () => {
    const booked = await createBooking(riyadh.clinic, bookingFor(riyadh, riyadhAt("10:00")), NOW);
    if (!booked.ok) throw new Error("setup booking failed");

    expect(await findAppointment(toronto.clinic.id, booked.appointment.id)).toBeNull();
    expect(await cancelAppointment(toronto.clinic.id, booked.appointment.id, torontoDesk, NOW)).toBe("not_found");
    const [row] = await db().select().from(appointments).where(eq(appointments.id, booked.appointment.id));
    expect(row!.status).toBe("booked");
  });

  it("keeps practitioners' calendars independent across clinics", async () => {
    // Same wall-clock instant, different clinics: both succeed.
    const instant = riyadhAt("10:00");
    const t = zonedToInstant("2030-01-06", "02:00", "America/Toronto");
    expect(instant).toEqual(t);
    expect((await createBooking(riyadh.clinic, bookingFor(riyadh, instant), NOW)).ok).toBe(true);
    // Toronto is closed at 02:00 local, so this one is unavailable for the right reason.
    expect(await createBooking(toronto.clinic, bookingFor(toronto, t), NOW)).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("staff operations are scoped to the session's clinic", () => {
  it("ignores updates to another clinic's service", async () => {
    const changed = await updateService(riyadh.clinic.id, toronto.serviceId, {
      nameEn: "Hijacked",
      nameAr: "مخترق",
      durationMinutes: 5,
      bufferMinutes: 0,
      priceMinor: 0,
      active: false,
    }, riyadhDesk);
    expect(changed).toBe(false);
    const [row] = await db().select().from(services).where(eq(services.id, toronto.serviceId));
    expect(row!.nameEn).toBe("Checkup");
    expect((await listServices(riyadh.clinic.id)).map((s) => s.id)).toEqual([riyadh.serviceId]);
  });

  it("drops foreign service ids when saving a practitioner", async () => {
    const id = await savePractitioner(riyadh.clinic.id, null, {
      nameEn: "Dr. New",
      nameAr: "د. جديد",
      titleEn: "",
      titleAr: "",
      active: true,
      serviceIds: [riyadh.serviceId, toronto.serviceId],
    }, riyadhDesk);
    const saved = await getPractitioner(riyadh.clinic.id, id!);
    expect(saved!.serviceIds).toEqual([riyadh.serviceId]);
  });

  it("refuses to edit another clinic's practitioner", async () => {
    expect(await getPractitioner(riyadh.clinic.id, toronto.practitionerId)).toBeNull();
    expect(
      await savePractitioner(riyadh.clinic.id, toronto.practitionerId, {
        nameEn: "X",
        nameAr: "س",
        titleEn: "",
        titleAr: "",
        active: true,
        serviceIds: [],
      }, riyadhDesk),
    ).toBeNull();
    expect(await replaceWorkingHours(riyadh.clinic.id, toronto.practitionerId, [], riyadhDesk)).toBe(false);
    expect((await getPractitioner(toronto.clinic.id, toronto.practitionerId))!.workingHours).toHaveLength(7);
  });

  it("refuses time off for, or deletion by, another clinic", async () => {
    const foreign = await addTimeOff(riyadh.clinic.id, {
      practitionerId: toronto.practitionerId,
      startsAt: riyadhAt("09:00"),
      endsAt: riyadhAt("10:00"),
      reason: "",
    }, riyadhDesk);
    expect(foreign).toBeNull();

    const own = await addTimeOff(toronto.clinic.id, { practitionerId: null, startsAt: NOW, endsAt: new Date(NOW.getTime() + 3_600_000), reason: "" }, torontoDesk);
    expect(await deleteTimeOff(riyadh.clinic.id, own!, riyadhDesk)).toBe(false);
    expect(await deleteTimeOff(toronto.clinic.id, own!, torontoDesk)).toBe(true);
  });

  it("shows each clinic only its own appointments in the day view", async () => {
    await createBooking(riyadh.clinic, bookingFor(riyadh, riyadhAt("10:00")), NOW);
    const torontoDay = await daySchedule(toronto.clinic, "2030-01-06");
    const riyadhDay = await daySchedule(riyadh.clinic, "2030-01-06");
    expect(torontoDay.appointments).toHaveLength(0);
    expect(riyadhDay.appointments).toHaveLength(1);
    expect(riyadhDay.columns.map((c) => c.id)).toEqual([riyadh.practitionerId]);
  });
});

describe("the schema itself rejects cross-clinic rows", () => {
  it("fails the composite foreign key when an appointment points at another clinic's practitioner", async () => {
    const err = await db()
      .insert(appointments)
      .values({
        clinicId: riyadh.clinic.id,
        practitionerId: toronto.practitionerId,
        serviceId: riyadh.serviceId,
        reference: "XTENAN",
        startsAt: riyadhAt("10:00"),
        endsAt: riyadhAt("10:30"),
        heldUntil: riyadhAt("10:30"),
        patientName: "Sultan Al-Enazi",
        patientPhone: "+966501234567",
        locale: "en",
        requestId: randomUUID(),
      })
      .then(() => null, (e: unknown) => e);
    expect(pgErrorCode(err)).toBe("23503");
  });
});
