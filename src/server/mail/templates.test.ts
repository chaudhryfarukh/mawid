import { describe, expect, it } from "vitest";
import { confirmationEmail, confirmationInvite, type Confirmation } from "./templates";

const base: Confirmation = {
  kind: "booked",
  locale: "en",
  patientName: "Grace Mendoza",
  clinic: {
    name: "Bustan Al-Sidra Dental Clinic",
    address: "Prince Turki Rd, Hittin, Riyadh",
    phone: "+966524187730",
    timeZone: "Asia/Riyadh",
    currency: "SAR",
  },
  service: { name: "Consultation", durationMinutes: 20, priceMinor: 15000 },
  practitionerName: "Dr. Sara Al-Qahtani",
  startsAt: new Date("2030-01-06T07:00:00Z"),
  endsAt: new Date("2030-01-06T07:20:00Z"),
  reference: "K7Q2XM",
  manageUrl: "https://mawid.example/en/c/bustan-dental/a/abc.def",
};

const arabic: Confirmation = {
  ...base,
  locale: "ar",
  patientName: "نورة العتيبي",
  clinic: { ...base.clinic, name: "عيادة بستان السدرة لطب الأسنان", address: "طريق الأمير تركي، حي حطين، الرياض" },
  service: { ...base.service, name: "استشارة" },
  practitionerName: "د. سارة القحطاني",
  manageUrl: "https://mawid.example/ar/c/bustan-dental/a/abc.def",
};

describe("confirmationEmail", () => {
  it("states the clinic-local time, service, price and reference in English", () => {
    const email = confirmationEmail(base);
    expect(email.subject).toBe("Booking confirmed: Consultation, Sun, Jan 6 10:00 AM");
    expect(email.text).toContain("Your appointment at Bustan Al-Sidra Dental Clinic is confirmed.");
    expect(email.text).toContain("When: Sunday, January 6, 2030 at 10:00 AM");
    expect(email.text).toContain("Consultation (20 minutes, SAR");
    expect(email.text).toContain("Booking reference: K7Q2XM");
    expect(email.text).toContain(base.manageUrl);
    expect(email.html).toContain('<html lang="en" dir="ltr">');
    expect(email.html).toContain(`href="${base.manageUrl}"`);
  });

  it("says the appointment moved when it was rescheduled", () => {
    const email = confirmationEmail({ ...base, kind: "moved" });
    expect(email.subject.startsWith("Appointment moved:")).toBe(true);
    expect(email.text).toContain("has moved to a new time");
  });

  it("writes Arabic right to left with Arabic-Indic digits and isolated left-to-right values", () => {
    const email = confirmationEmail(arabic);
    expect(email.subject).toMatch(/^تأكيد الحجز: استشارة، /);
    expect(email.subject).toMatch(/[٠-٩]/);
    expect(email.html).toContain('<html lang="ar" dir="rtl">');
    expect(email.html).toContain("text-align:right");
    expect(email.html).toContain('<bdi dir="ltr">K7Q2XM</bdi>');
    expect(email.text).toContain("رقم الحجز: \u2066K7Q2XM\u2069");
    expect(email.text).toContain("\u2066+966 52 418 7730\u2069");
    expect(email.text).toContain(`\u2066${arabic.manageUrl}\u2069`);
  });

  it("escapes what patients typed in the HTML part", () => {
    const email = confirmationEmail({ ...base, patientName: `<img src=x onerror="alert(1)">` });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("Hello &lt;img src=x onerror=&quot;alert(1)&quot;&gt;,");
    // Plain text is not markup and stays as typed.
    expect(email.text).toContain(`Hello <img src=x onerror="alert(1)">,`);
  });

  it("leaves out the address row when the clinic has none", () => {
    const email = confirmationEmail({ ...base, clinic: { ...base.clinic, address: "" } });
    expect(email.text).not.toContain("Address:");
  });
});

describe("confirmationInvite", () => {
  it("titles the event in the patient's language and links back to the booking", () => {
    const ics = confirmationInvite(arabic, "id@mawid.example", 1, new Date("2030-01-01T00:00:00Z")).replace(/\r\n /g, "");
    expect(ics).toContain("SUMMARY:استشارة في عيادة بستان السدرة لطب الأسنان");
    expect(ics).toContain("SEQUENCE:1");
    expect(ics).toContain(`URL:${arabic.manageUrl}`);
    // The Arabic comma is not the iCalendar separator, so it is left unescaped.
    expect(ics).toContain("LOCATION:طريق الأمير تركي، حي حطين، الرياض");
  });
});
