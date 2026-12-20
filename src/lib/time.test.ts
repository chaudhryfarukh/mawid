import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  instantToCivil,
  isCivilDate,
  isValidTimeZone,
  isWallTime,
  offsetMinutes,
  startOfWeek,
  todayIn,
  weekdayOf,
  zonedToInstant,
} from "./time";

const iso = (d: Date) => d.toISOString();

describe("civil dates", () => {
  it("validates real calendar dates only", () => {
    expect(isCivilDate("2026-02-28")).toBe(true);
    expect(isCivilDate("2028-02-29")).toBe(true);
    expect(isCivilDate("2026-02-29")).toBe(false);
    expect(isCivilDate("2026-13-01")).toBe(false);
    expect(isCivilDate("2026-1-01")).toBe(false);
  });

  it("validates 24h wall times", () => {
    expect(isWallTime("00:00")).toBe(true);
    expect(isWallTime("23:59")).toBe(true);
    expect(isWallTime("24:00")).toBe(false);
    expect(isWallTime("9:00")).toBe(false);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-20", "2027-01-03")).toBe(14);
  });

  it("numbers weekdays from Sunday", () => {
    expect(weekdayOf("2026-12-20")).toBe(0);
    expect(weekdayOf("2026-12-25")).toBe(5);
  });

  it("finds the start of the week for any first day", () => {
    // Thursday 2026-12-24.
    expect(startOfWeek("2026-12-24", 0)).toBe("2026-12-20");
    expect(startOfWeek("2026-12-24", 1)).toBe("2026-12-21");
    expect(startOfWeek("2026-12-24", 6)).toBe("2026-12-19");
    expect(startOfWeek("2026-12-20", 0)).toBe("2026-12-20");
    // A Saturday-first week that crosses the new year.
    expect(startOfWeek("2027-01-01", 6)).toBe("2026-12-26");
  });
});

describe("zonedToInstant", () => {
  it("handles fixed-offset zones", () => {
    expect(iso(zonedToInstant("2026-01-15", "09:00", "Asia/Riyadh"))).toBe("2026-01-15T06:00:00.000Z");
    expect(iso(zonedToInstant("2026-07-15", "09:00", "Asia/Dubai"))).toBe("2026-07-15T05:00:00.000Z");
  });

  it("uses standard and daylight offsets in Toronto", () => {
    expect(iso(zonedToInstant("2026-01-15", "09:00", "America/Toronto"))).toBe("2026-01-15T14:00:00.000Z");
    expect(iso(zonedToInstant("2026-07-15", "09:00", "America/Toronto"))).toBe("2026-07-15T13:00:00.000Z");
  });

  it("pushes times in the spring-forward gap later by the gap length", () => {
    // 02:30 does not exist in Toronto on 2026-03-08; it reads as 03:30 EDT.
    const t = zonedToInstant("2026-03-08", "02:30", "America/Toronto");
    expect(iso(t)).toBe("2026-03-08T07:30:00.000Z");
    expect(instantToCivil(t, "America/Toronto").time).toBe("03:30");

    const london = zonedToInstant("2026-03-29", "01:30", "Europe/London");
    expect(instantToCivil(london, "Europe/London").time).toBe("02:30");
  });

  it("resolves the fall-back overlap to the earlier instant", () => {
    // 01:30 happens twice in Toronto on 2026-11-01: first in EDT, then in EST.
    expect(iso(zonedToInstant("2026-11-01", "01:30", "America/Toronto"))).toBe("2026-11-01T05:30:00.000Z");
    expect(iso(zonedToInstant("2026-10-25", "01:30", "Europe/London"))).toBe("2026-10-25T00:30:00.000Z");
  });

  it("round-trips through instantToCivil away from transitions", () => {
    for (const tz of ["Asia/Riyadh", "Europe/London", "America/Toronto", "Asia/Kolkata"]) {
      const t = zonedToInstant("2026-05-04", "16:45", tz);
      expect(instantToCivil(t, tz)).toEqual({ date: "2026-05-04", time: "16:45", weekday: 1 });
    }
  });
});

describe("offsets and local dates", () => {
  it("reports non-hour offsets to the minute", () => {
    expect(offsetMinutes(new Date("2026-06-01T00:00:00Z"), "Asia/Kolkata")).toBe(330);
    expect(offsetMinutes(new Date("2026-06-01T00:00:00Z"), "Asia/Kathmandu")).toBe(345);
    expect(offsetMinutes(new Date("2026-01-01T00:00:00Z"), "America/Toronto")).toBe(-300);
  });

  it("derives today from the clinic zone, not UTC", () => {
    const lateUtc = new Date("2026-01-14T22:00:00Z");
    expect(todayIn("Asia/Riyadh", lateUtc)).toBe("2026-01-15");
    expect(todayIn("America/Toronto", lateUtc)).toBe("2026-01-14");
    expect(instantToCivil(lateUtc, "Asia/Riyadh").weekday).toBe(4);
  });

  it("rejects unknown zones", () => {
    expect(isValidTimeZone("Asia/Riyadh")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
  });
});
