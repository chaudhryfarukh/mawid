import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { BOM } from "@/lib/csv";
import { instantToCivil, zonedToInstant } from "@/lib/time";
import { recentActivity, type Actor } from "@/server/audit";
import { cancelAppointment, createBooking } from "@/server/booking";
import { closeDb } from "@/server/db";
import { exportAppointments } from "@/server/export";
import { bookingFor, makeClinic, resetDb, staffActor, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
const en = messages("en");

// Auckland is UTC+13 in January, so a clinic-local day straddles two UTC days.
let f: ClinicFixture;
let owner: Actor;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("auckland-test", "Pacific/Auckland", "NZ");
  owner = await staffActor(f.clinic.id, "Reem Al-Dosari");
});

afterAll(closeDb);

async function book(date: string, time: string, patientName = "Noura Al-Otaibi") {
  const result = await createBooking(f.clinic, bookingFor(f, zonedToInstant(date, time, f.clinic.timeZone), { patientName }), NOW);
  if (!result.ok) throw new Error(`setup booking failed: ${result.reason}`);
  return result.appointment;
}

const lines = (csv: string) => csv.slice(BOM.length).split("\r\n").filter(Boolean);

describe("exportAppointments", () => {
  it("selects by clinic-local day, not UTC day", async () => {
    const first = await book("2030-01-06", "09:00"); // 2030-01-05T20:00Z
    await book("2030-01-07", "09:00"); // 2030-01-06T20:00Z

    const { csv, count } = await exportAppointments(f.clinic, { from: "2030-01-06", to: "2030-01-06" }, owner, "en", en);
    const booked = instantToCivil(first.createdAt, f.clinic.timeZone);
    expect(count).toBe(1);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(lines(csv)).toEqual([
      "Reference,Date,Start,End,Status,Service,Practitioner,Patient,Phone,Email,Booked at",
      `${first.reference},2030-01-06,09:00,09:30,Booked,Checkup,Dr. Lina Haddad,Noura Al-Otaibi,+966 50 123 4567,,${booked.date} ${booked.time}`,
    ]);
  });

  it("includes cancellations and leaves out other clinics", async () => {
    const kept = await book("2030-01-06", "10:00");
    const dropped = await book("2030-01-06", "11:00");
    await cancelAppointment(f.clinic.id, dropped.id, owner, NOW);
    const other = await makeClinic("riyadh-test");
    await createBooking(other.clinic, bookingFor(other, zonedToInstant("2030-01-06", "10:00", "Asia/Riyadh")), NOW);

    const { csv } = await exportAppointments(f.clinic, { from: "2030-01-01", to: "2030-01-31" }, owner, "en", en);
    const rows = lines(csv).slice(1);
    expect(rows.map((r) => r.split(",")[0])).toEqual([kept.reference, dropped.reference]);
    expect(rows[1]).toContain(",Cancelled,");
  });

  it("writes Arabic headers and names, and defuses formulas in patient text", async () => {
    await book("2030-01-06", "10:00", '=HYPERLINK("https://evil.example","x")');
    const { csv } = await exportAppointments(f.clinic, { from: "2030-01-06", to: "2030-01-06" }, owner, "ar", messages("ar"));
    const [header, row] = lines(csv);
    expect(header).toBe("رقم الحجز,التاريخ,البداية,النهاية,الحالة,الخدمة,الطبيب,المراجع,الجوال,البريد الإلكتروني,وقت الحجز");
    expect(row).toContain(",محجوز,فحص,د. لينا حداد,");
    expect(row).toContain(`"'=HYPERLINK(""https://evil.example"",""x"")"`);
  });

  it("logs who exported which days and how many rows", async () => {
    await book("2030-01-06", "10:00");
    await exportAppointments(f.clinic, { from: "2030-01-01", to: "2030-01-31" }, owner, "en", en);

    const [entry] = await recentActivity(f.clinic.id);
    expect(entry).toMatchObject({ actorName: "Reem Al-Dosari", subjectId: null });
    expect(entry!.entry).toEqual({ action: "appointments.exported", details: { from: "2030-01-01", to: "2030-01-31", count: 1 } });
  });
});
