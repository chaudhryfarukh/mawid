import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { verifyAppointmentToken } from "@/lib/tokens";
import { zonedToInstant } from "@/lib/time";
import { cancelAppointment, createBooking, rescheduleAppointment } from "@/server/booking";
import { closeDb } from "@/server/db";
import { sendConfirmation } from "@/server/mail/confirmations";
import type { Mailer, Message } from "@/server/mail/mailer";
import type { Appointment } from "@/server/schema";
import { bookingFor, makeClinic, PATIENT, resetDb, type ClinicFixture } from "./fixtures";

const NOW = new Date("2030-01-01T00:00:00Z");
const at = (time: string) => zonedToInstant("2030-01-06", time, "Asia/Riyadh");

class RecordingMailer implements Mailer {
  sent: Message[] = [];
  async send(message: Message) {
    this.sent.push(message);
  }
}

let f: ClinicFixture;
let mailer: RecordingMailer;

beforeEach(async () => {
  await resetDb();
  f = await makeClinic("riyadh-test");
  mailer = new RecordingMailer();
});

afterAll(closeDb);

async function book(overrides: Parameters<typeof bookingFor>[2] = {}): Promise<Appointment> {
  const result = await createBooking(f.clinic, bookingFor(f, at("10:00"), overrides), NOW);
  if (!result.ok) throw new Error(`setup booking failed: ${result.reason}`);
  return result.appointment;
}

const ics = (m: Message) => m.attachments[0]!.content.replace(/\r\n /g, "");

describe("sendConfirmation", () => {
  it("emails the patient in the language they booked in, from the clinic's name", async () => {
    const a = await book({ patientEmail: "noura@example.com", locale: "ar" });
    await sendConfirmation(f.clinic, a.id, "booked", { mailer, now: NOW });

    expect(mailer.sent).toHaveLength(1);
    const [m] = mailer.sent as [Message];
    expect(m.to).toBe("noura@example.com");
    expect(m.from).toEqual({ name: "عيادة riyadh-test", address: "bookings@mawid.example" });
    expect(m.subject).toMatch(/^تأكيد الحجز: فحص، /);
    expect(m.tag).toBe(a.reference);
  });

  it("links to the manage page on the configured origin with a valid token", async () => {
    const a = await book({ patientEmail: "noura@example.com", locale: "en" });
    await sendConfirmation(f.clinic, a.id, "booked", { mailer, now: NOW });

    const url = new URL(/https:\/\/\S+/.exec(mailer.sent[0]!.text)![0]);
    expect(url.origin).toBe("https://mawid.example");
    expect(url.pathname).toMatch(/^\/en\/c\/riyadh-test\/a\//);
    expect(verifyAppointmentToken(url.pathname.split("/").at(-1)!, "integration-test-secret-at-least-32-chars")).toBe(a.id);
  });

  it("attaches a calendar file whose sequence grows with each move", async () => {
    const a = await book({ patientEmail: "noura@example.com" });
    await sendConfirmation(f.clinic, a.id, "booked", { mailer, now: NOW });
    await rescheduleAppointment(f.clinic, a.id, at("14:00"), NOW);
    await sendConfirmation(f.clinic, a.id, "moved", { mailer, now: NOW });

    const [first, moved] = mailer.sent as [Message, Message];
    expect(ics(first)).toContain(`UID:${a.id}@mawid.example`);
    expect(ics(first)).toContain("SEQUENCE:0");
    expect(ics(moved)).toContain(`UID:${a.id}@mawid.example`);
    expect(ics(moved)).toContain("SEQUENCE:1");
    expect(ics(moved)).toContain("DTSTART:20300106T110000Z");
    expect(moved.attachments[0]!.contentType).toContain("method=PUBLISH");
  });

  it("sends nothing when the patient left no email, or the appointment is cancelled", async () => {
    const noEmail = await book();
    await sendConfirmation(f.clinic, noEmail.id, "booked", { mailer, now: NOW });

    const cancelled = await createBooking(f.clinic, bookingFor(f, at("12:00"), { patientEmail: "x@example.com" }), NOW);
    if (!cancelled.ok) throw new Error("setup booking failed");
    await cancelAppointment(f.clinic.id, cancelled.appointment.id, PATIENT, NOW);
    await sendConfirmation(f.clinic, cancelled.appointment.id, "booked", { mailer, now: NOW });

    expect(mailer.sent).toEqual([]);
  });

  it("does not throw when delivery fails, since the booking already succeeded", async () => {
    const a = await book({ patientEmail: "noura@example.com" });
    const failing: Mailer = { send: () => Promise.reject(new Error("connect ETIMEDOUT")) };
    await expect(sendConfirmation(f.clinic, a.id, "booked", { mailer: failing, now: NOW })).resolves.toBeUndefined();
  });

  it("does not mail another clinic's patient", async () => {
    const other = await makeClinic("toronto-test", "America/Toronto", "CA");
    const a = await book({ patientEmail: "noura@example.com" });
    await sendConfirmation(other.clinic, a.id, "booked", { mailer, now: NOW });
    expect(mailer.sent).toEqual([]);
  });
});
