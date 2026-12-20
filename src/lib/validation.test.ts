import { describe, expect, it } from "vitest";
import {
  bookingSchema,
  exportRangeSchema,
  fieldErrors,
  loginSchema,
  serviceSchema,
  timeOffSchema,
  weeklyHoursSchema,
} from "./validation";

const booking = {
  serviceId: "0b6f3c1e-8a4d-4f7b-9c2e-5d1a2b3c4d5e",
  practitionerId: "1c7e4d2f-9b5e-4a8c-8d3f-6e2b3c4d5e6f",
  start: "2026-01-04T06:00:00.000Z",
  requestId: "2d8f5e3a-ac6f-4b9d-9e4a-7f3c4d5e6f7a",
  patientName: "  نورة العتيبي ",
  patientPhone: "٠٥٠١٢٣٤٥٦٧",
  patientEmail: " Noura@Example.com ",
};

describe("bookingSchema", () => {
  it("normalises an Arabic name, Arabic-Indic phone digits and email case", () => {
    const parsed = bookingSchema("SA").parse(booking);
    expect(parsed.patientName).toBe("نورة العتيبي");
    expect(parsed.patientPhone).toBe("+966501234567");
    expect(parsed.patientEmail).toBe("noura@example.com");
    expect(parsed.start).toEqual(new Date("2026-01-04T06:00:00Z"));
  });

  it("treats a blank email as absent", () => {
    expect(bookingSchema("SA").parse({ ...booking, patientEmail: "" }).patientEmail).toBeNull();
  });

  it("reads local numbers against the clinic's country", () => {
    const toronto = bookingSchema("CA").parse({ ...booking, patientPhone: "416-555-0123" });
    expect(toronto.patientPhone).toBe("+14165550123");
    expect(bookingSchema("SA").safeParse({ ...booking, patientPhone: "416-555-0123" }).success).toBe(false);
  });

  it("reports message keys per field", () => {
    const result = bookingSchema("SA").safeParse({ ...booking, patientName: "x", patientPhone: "123", patientEmail: "nope" });
    expect(result.success).toBe(false);
    expect(fieldErrors(result.error!)).toEqual({
      patientName: "tooShort",
      patientPhone: "invalidPhone",
      patientEmail: "invalidEmail",
    });
  });

  it("requires an offset on the start time", () => {
    expect(bookingSchema("SA").safeParse({ ...booking, start: "2026-01-04T09:00" }).success).toBe(false);
  });
});

describe("admin schemas", () => {
  it("lower-cases login emails", () => {
    expect(loginSchema.parse({ email: " Owner@Clinic.Example ", password: "x" }).email).toBe("owner@clinic.example");
  });

  it("coerces form numbers and checkboxes", () => {
    const form = { nameEn: "Cleaning", nameAr: "تنظيف", durationMinutes: "45", bufferMinutes: "10", price: "350", active: "on" };
    expect(serviceSchema("SAR").parse(form)).toEqual({
      nameEn: "Cleaning",
      nameAr: "تنظيف",
      durationMinutes: 45,
      bufferMinutes: 10,
      priceMinor: 35000,
      active: true,
    });
    expect(serviceSchema("SAR").parse({ ...form, active: undefined }).active).toBe(false);
  });

  it("reads prices in major units and stores minor units", () => {
    const form = { nameEn: "Follow-up", nameAr: "متابعة", durationMinutes: "30", bufferMinutes: "0" };
    expect(serviceSchema("CAD").parse({ ...form, price: "95.50" }).priceMinor).toBe(9550);
    expect(serviceSchema("CAD").parse({ ...form, price: "0" }).priceMinor).toBe(0);
    expect(fieldErrors(serviceSchema("CAD").safeParse({ ...form, price: "95.505" }).error!)).toEqual({ price: "invalidPrice" });
    expect(fieldErrors(serviceSchema("CAD").safeParse({ ...form, price: "ninety" }).error!)).toEqual({ price: "invalidPrice" });
    expect(fieldErrors(serviceSchema("CAD").safeParse({ ...form, price: " " }).error!)).toEqual({ price: "required" });
    expect(fieldErrors(serviceSchema("CAD").safeParse({ ...form, price: "-5" }).error!)).toEqual({ price: "outOfRange" });
  });

  it("accepts split shifts and rejects overlapping or inverted windows", () => {
    expect(
      weeklyHoursSchema.safeParse([
        { weekday: 0, start: "09:00", end: "13:00" },
        { weekday: 0, start: "16:00", end: "21:00" },
      ]).success,
    ).toBe(true);

    const overlap = weeklyHoursSchema.safeParse([
      { weekday: 1, start: "09:00", end: "13:00" },
      { weekday: 1, start: "12:00", end: "15:00" },
    ]);
    expect(overlap.error?.issues[0]?.message).toBe("overlap");

    const inverted = weeklyHoursSchema.safeParse([{ weekday: 2, start: "17:00", end: "09:00" }]);
    expect(inverted.error?.issues[0]?.message).toBe("endBeforeStart");
  });

  it("validates time off ranges and maps a blank practitioner to the whole clinic", () => {
    const ok = timeOffSchema.parse({
      practitionerId: "",
      startDate: "2026-03-19",
      startTime: "00:00",
      endDate: "2026-03-23",
      endTime: "00:00",
      reason: "Eid al-Fitr",
    });
    expect(ok.practitionerId).toBeNull();

    const bad = timeOffSchema.safeParse({ ...ok, practitionerId: "", endDate: "2026-03-18" });
    expect(bad.error?.issues[0]?.message).toBe("endBeforeStart");
  });

  it("accepts export ranges up to a leap year long, in order", () => {
    expect(exportRangeSchema.safeParse({ from: "2028-01-01", to: "2028-01-01" }).success).toBe(true);
    expect(exportRangeSchema.safeParse({ from: "2028-01-01", to: "2028-12-31" }).success).toBe(true);

    const tooLong = exportRangeSchema.safeParse({ from: "2028-01-01", to: "2029-01-01" });
    expect(tooLong.error?.issues[0]?.message).toBe("invalidRange");
    const backwards = exportRangeSchema.safeParse({ from: "2028-02-01", to: "2028-01-31" });
    expect(backwards.error?.issues[0]?.message).toBe("invalidRange");
    expect(exportRangeSchema.safeParse({ from: "2028-02-30", to: "2028-03-01" }).success).toBe(false);
  });
});
