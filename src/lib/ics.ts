/*
 * Just enough iCalendar (RFC 5545) for one appointment as an email
 * attachment. Times are written in UTC, so no VTIMEZONE block is needed and
 * the patient's calendar shows the right moment in whatever zone it uses.
 */

export interface CalendarEvent {
  /** Stable across reschedules, so calendars update the event instead of adding one. */
  uid: string;
  /** Bumped on every change; a calendar ignores an update whose sequence isn't higher. */
  sequence: number;
  start: Date;
  end: Date;
  /** When this version of the file was produced. */
  stamp: Date;
  summary: string;
  description: string;
  location: string;
  url: string;
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const text = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

const utf8Length = (codePoint: number) => (codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4);

/**
 * Lines are limited to 75 octets, not characters. An Arabic letter is two
 * octets, so folding by string length would overrun, and splitting by bytes
 * could cut a character in half.
 */
export function fold(line: string): string {
  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    // Continuation lines start with a space, which counts toward the 75.
    const limit = lines.length === 0 ? 75 : 74;
    const size = utf8Length(char.codePointAt(0)!);
    if (octets + size > limit) {
      lines.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  lines.push(current);
  return lines.join("\r\n ");
}

export function calendarFile(event: CalendarEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mawid//appointments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `SEQUENCE:${event.sequence}`,
    `DTSTAMP:${utc(event.stamp)}`,
    `DTSTART:${utc(event.start)}`,
    `DTEND:${utc(event.end)}`,
    `SUMMARY:${text(event.summary)}`,
    `LOCATION:${text(event.location)}`,
    `DESCRIPTION:${text(event.description)}`,
    `URL:${event.url}`,
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
