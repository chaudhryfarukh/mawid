import { describe, expect, it } from "vitest";
import { calendarFile, fold, type CalendarEvent } from "./ics";

const event: CalendarEvent = {
  uid: "0b6e2a52-6c2e-4b8e-9d1c-2f4f3c1a9e10@mawid.example",
  sequence: 0,
  start: new Date("2030-01-06T07:00:00Z"),
  end: new Date("2030-01-06T07:30:00Z"),
  stamp: new Date("2030-01-01T09:15:42.123Z"),
  summary: "Consultation at Bustan Al-Sidra Dental Clinic",
  description: "Booking reference K7Q2XM",
  location: "Prince Turki Rd, Hittin, Riyadh",
  url: "https://mawid.example/en/c/bustan-dental/a/token",
};

const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const property = (ics: string, name: string) => unfold(ics).split("\r\n").find((l) => l.startsWith(`${name}:`));

describe("calendarFile", () => {
  it("writes a single UTC event with CRLF line endings", () => {
    const ics = calendarFile(event);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
    expect(property(ics, "DTSTART")).toBe("DTSTART:20300106T070000Z");
    expect(property(ics, "DTEND")).toBe("DTEND:20300106T073000Z");
    expect(property(ics, "DTSTAMP")).toBe("DTSTAMP:20300101T091542Z");
    expect(property(ics, "METHOD")).toBe("METHOD:PUBLISH");
  });

  it("carries the uid and sequence a calendar needs to update the event in place", () => {
    const moved = calendarFile({ ...event, sequence: 2 });
    expect(property(moved, "UID")).toBe(`UID:${event.uid}`);
    expect(property(moved, "SEQUENCE")).toBe("SEQUENCE:2");
  });

  it("escapes the characters that are structural in TEXT values", () => {
    const ics = calendarFile({ ...event, location: "Suite 4, Tower B; Riyadh", description: "Line one\nback\\slash" });
    expect(property(ics, "LOCATION")).toBe("LOCATION:Suite 4\\, Tower B\\; Riyadh");
    expect(property(ics, "DESCRIPTION")).toBe("DESCRIPTION:Line one\\nback\\\\slash");
  });
});

describe("fold", () => {
  const encoder = new TextEncoder();

  it("leaves short lines alone", () => {
    expect(fold("SUMMARY:Checkup")).toBe("SUMMARY:Checkup");
  });

  it("keeps every line within 75 octets for Arabic text without splitting a character", () => {
    const summary = `SUMMARY:${"استشارة في عيادة بستان السدرة لطب الأسنان، الرياض. ".repeat(4)}`;
    const folded = fold(summary);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      // A cut through a two-byte letter would surface as U+FFFD on decode.
      expect(new TextDecoder().decode(encoder.encode(line))).not.toContain("\uFFFD");
    }
    expect(folded.replace(/\r\n /g, "")).toBe(summary);
  });

  it("counts four-byte characters as four octets", () => {
    // U+1D538, outside the Basic Multilingual Plane.
    const folded = fold(`X:${"\u{1D538}".repeat(30)}`);
    for (const line of folded.split("\r\n")) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
  });
});
