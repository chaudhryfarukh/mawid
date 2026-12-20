import { describe, expect, it } from "vitest";
import { availableSlots, bookingWindow, isBookable, type BookingRules, type SlotQuery } from "./availability";
import { instantToCivil, zonedToInstant } from "./time";

const riyadh: BookingRules = {
  timeZone: "Asia/Riyadh",
  slotIntervalMinutes: 30,
  minNoticeMinutes: 0,
  maxAdvanceDays: 60,
};

// 2026-01-04 is a Sunday, a working day in Riyadh.
const SUNDAY = "2026-01-04";
const longBefore = new Date("2026-01-01T00:00:00Z");

function query(overrides: Partial<SlotQuery> = {}): SlotQuery {
  return {
    from: SUNDAY,
    to: SUNDAY,
    now: longBefore,
    durationMinutes: 30,
    bufferMinutes: 0,
    workingHours: [{ weekday: 0, start: "09:00", end: "12:00" }],
    timeOff: [],
    occupied: [],
    ...overrides,
  };
}

function localTimes(rules: BookingRules, q: SlotQuery): string[] {
  return availableSlots(rules, q).flatMap((d) => d.slots.map((s) => instantToCivil(s.start, rules.timeZone).time));
}

const at = (date: string, time: string, tz = "Asia/Riyadh") => zonedToInstant(date, time, tz);

describe("availableSlots: working hours", () => {
  it("steps through a window at the slot interval", () => {
    expect(localTimes(riyadh, query())).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"]);
  });

  it("returns instants in UTC and ends at start + duration", () => {
    const [day] = availableSlots(riyadh, query());
    expect(day!.slots[0]!.start.toISOString()).toBe("2026-01-04T06:00:00.000Z");
    expect(day!.slots[0]!.end.toISOString()).toBe("2026-01-04T06:30:00.000Z");
  });

  it("only offers starts where the whole service fits before closing", () => {
    const q = query({ durationMinutes: 45, workingHours: [{ weekday: 0, start: "09:00", end: "10:00" }] });
    expect(localTimes({ ...riyadh, slotIntervalMinutes: 15 }, q)).toEqual(["09:00", "09:15"]);
  });

  it("lets the buffer run past closing time", () => {
    const q = query({ bufferMinutes: 15, workingHours: [{ weekday: 0, start: "09:00", end: "10:00" }] });
    expect(localTimes(riyadh, q)).toEqual(["09:00", "09:30"]);
  });

  it("supports split shifts without bridging the break", () => {
    const q = query({
      durationMinutes: 60,
      workingHours: [
        { weekday: 0, start: "16:00", end: "18:00" },
        { weekday: 0, start: "09:00", end: "13:00" },
      ],
    });
    expect(localTimes(riyadh, q)).toEqual([
      "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00",
      "16:00", "16:30", "17:00",
    ]);
  });

  it("de-duplicates overlapping windows", () => {
    const q = query({
      workingHours: [
        { weekday: 0, start: "09:00", end: "10:30" },
        { weekday: 0, start: "10:00", end: "11:00" },
      ],
    });
    expect(localTimes(riyadh, q)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("returns an empty day when the practitioner does not work that weekday", () => {
    const days = availableSlots(riyadh, query({ from: "2026-01-04", to: "2026-01-09" }));
    expect(days.map((d) => [d.date, d.slots.length])).toEqual([
      ["2026-01-04", 6],
      ["2026-01-05", 0],
      ["2026-01-06", 0],
      ["2026-01-07", 0],
      ["2026-01-08", 0],
      ["2026-01-09", 0],
    ]);
  });

  it("ignores empty or inverted windows", () => {
    const q = query({ workingHours: [{ weekday: 0, start: "12:00", end: "09:00" }, { weekday: 0, start: "10:00", end: "10:00" }] });
    expect(localTimes(riyadh, q)).toEqual([]);
  });
});

describe("availableSlots: existing appointments and buffers", () => {
  // Existing 10:00-10:30 appointment with a 10 minute buffer holds 10:00-10:40.
  const occupied = [{ start: at(SUNDAY, "10:00"), end: at(SUNDAY, "10:40") }];

  it("keeps a new appointment's buffer clear of the next appointment", () => {
    const q = query({ bufferMinutes: 10, occupied });
    expect(localTimes({ ...riyadh, slotIntervalMinutes: 15 }, q)).toEqual([
      "09:00", "09:15",
      "10:45", "11:00", "11:15", "11:30",
    ]);
  });

  it("treats intervals as half-open, so back-to-back bookings fit", () => {
    const q = query({ occupied: [{ start: at(SUNDAY, "09:30"), end: at(SUNDAY, "10:00") }] });
    expect(localTimes(riyadh, q)).toEqual(["09:00", "10:00", "10:30", "11:00", "11:30"]);
  });

  it("respects occupied ranges that started the previous day", () => {
    const q = query({ occupied: [{ start: at("2026-01-03", "23:00"), end: at(SUNDAY, "10:15") }] });
    expect(localTimes(riyadh, q)).toEqual(["10:30", "11:00", "11:30"]);
  });
});

describe("availableSlots: time off", () => {
  it("removes slots whose visit overlaps time off", () => {
    const q = query({ timeOff: [{ start: at(SUNDAY, "10:00"), end: at(SUNDAY, "11:00") }] });
    expect(localTimes(riyadh, q)).toEqual(["09:00", "09:30", "11:00", "11:30"]);
  });

  it("allows the buffer to overlap time off", () => {
    const q = query({ bufferMinutes: 15, timeOff: [{ start: at(SUNDAY, "11:00"), end: at(SUNDAY, "12:00") }] });
    expect(localTimes(riyadh, q)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("closes the whole day for a clinic-wide closure", () => {
    const q = query({ timeOff: [{ start: at(SUNDAY, "00:00"), end: at("2026-01-05", "00:00") }] });
    expect(localTimes(riyadh, q)).toEqual([]);
  });
});

describe("availableSlots: notice and booking window", () => {
  it("enforces minimum notice from now", () => {
    const rules = { ...riyadh, slotIntervalMinutes: 15, minNoticeMinutes: 120 };
    const q = query({ now: at(SUNDAY, "08:50") });
    expect(localTimes(rules, q)[0]).toBe("11:00");
  });

  it("never offers slots in the past", () => {
    const q = query({ now: at(SUNDAY, "10:10") });
    expect(localTimes(riyadh, q)).toEqual(["10:30", "11:00", "11:30"]);
  });

  it("clips the range to today and the max-advance horizon", () => {
    const rules = { ...riyadh, maxAdvanceDays: 7 };
    const days = availableSlots(rules, query({ now: at("2026-01-02", "12:00"), from: "2025-12-01", to: "2026-03-01" }));
    expect(days[0]!.date).toBe("2026-01-02");
    expect(days.at(-1)!.date).toBe("2026-01-09");
    expect(days).toHaveLength(8);
  });

  it("returns nothing for a range entirely beyond the horizon", () => {
    const rules = { ...riyadh, maxAdvanceDays: 7 };
    expect(availableSlots(rules, query({ from: "2026-02-01", to: "2026-02-07" }))).toEqual([]);
  });

  it("computes the horizon from the clinic's local date", () => {
    // 22:30 UTC on Jan 3 is already Jan 4 in Riyadh.
    expect(bookingWindow(riyadh, new Date("2026-01-03T22:30:00Z"))).toEqual({ first: "2026-01-04", last: "2026-03-05" });
  });
});

describe("availableSlots: daylight saving", () => {
  const toronto: BookingRules = { timeZone: "America/Toronto", slotIntervalMinutes: 60, minNoticeMinutes: 0, maxAdvanceDays: 365 };
  const london: BookingRules = { ...toronto, timeZone: "Europe/London" };
  const sundays = (start: string, end: string) => [{ weekday: 0, start, end }];

  it("keeps local opening times across Toronto's spring-forward", () => {
    const q = query({ from: "2026-03-01", to: "2026-03-08", durationMinutes: 60, workingHours: sundays("09:00", "17:00") });
    const [before, , , , , , , after] = availableSlots(toronto, q);
    expect(before!.slots[0]!.start.toISOString()).toBe("2026-03-01T14:00:00.000Z");
    expect(after!.slots[0]!.start.toISOString()).toBe("2026-03-08T13:00:00.000Z");
    expect(before!.slots).toHaveLength(8);
    expect(after!.slots).toHaveLength(8);
  });

  it("loses an hour of slots when a window spans the spring-forward gap", () => {
    const q = query({ from: "2026-03-08", to: "2026-03-08", durationMinutes: 60, workingHours: sundays("00:00", "05:00") });
    expect(localTimes(toronto, q)).toEqual(["00:00", "01:00", "03:00", "04:00"]);
  });

  it("gains an hour of slots when a window spans the fall-back overlap", () => {
    const q = query({ from: "2026-11-01", to: "2026-11-01", durationMinutes: 60, workingHours: sundays("00:00", "04:00") });
    const [day] = availableSlots(toronto, q);
    expect(day!.slots.map((s) => s.start.toISOString())).toEqual([
      "2026-11-01T04:00:00.000Z", // 00:00 EDT
      "2026-11-01T05:00:00.000Z", // 01:00 EDT
      "2026-11-01T06:00:00.000Z", // 01:00 EST, the repeated hour
      "2026-11-01T07:00:00.000Z", // 02:00 EST
      "2026-11-01T08:00:00.000Z", // 03:00 EST
    ]);
  });

  it("starts a window that opens inside the gap at the first real instant after it", () => {
    const q = query({ from: "2026-03-08", to: "2026-03-08", durationMinutes: 30, workingHours: sundays("02:00", "04:00") });
    expect(localTimes({ ...toronto, slotIntervalMinutes: 30 }, q)).toEqual(["03:00", "03:30"]);
  });

  it("tracks London's transitions on a different date than North America", () => {
    const q = query({ from: "2026-03-22", to: "2026-03-29", durationMinutes: 60, workingHours: sundays("09:00", "12:00") });
    const days = availableSlots(london, q);
    expect(days[0]!.slots[0]!.start.toISOString()).toBe("2026-03-22T09:00:00.000Z");
    expect(days[7]!.slots[0]!.start.toISOString()).toBe("2026-03-29T08:00:00.000Z");

    const autumn = availableSlots(london, { ...q, from: "2026-10-25", to: "2026-10-25" });
    expect(autumn[0]!.slots[0]!.start.toISOString()).toBe("2026-10-25T09:00:00.000Z");
  });

  it("opens at the same wall-clock time every weekday of a week spanning a transition", () => {
    const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "08:00", end: "16:00" }));
    const q = query({ from: "2026-10-26", to: "2026-11-06", durationMinutes: 30, workingHours: weekdays });
    const openings = availableSlots(toronto, q)
      .filter((d) => d.slots.length > 0)
      .map((d) => instantToCivil(d.slots[0]!.start, "America/Toronto").time);
    expect(openings).toHaveLength(10);
    expect(new Set(openings)).toEqual(new Set(["08:00"]));
  });
});

describe("isBookable", () => {
  it("accepts exactly the offered starts", () => {
    expect(isBookable(riyadh, query(), at(SUNDAY, "09:30"))).toBe(true);
  });

  it("rejects misaligned, closed or taken starts", () => {
    expect(isBookable(riyadh, query(), at(SUNDAY, "09:10"))).toBe(false);
    expect(isBookable(riyadh, query(), at(SUNDAY, "13:00"))).toBe(false);
    const occupied = [{ start: at(SUNDAY, "09:30"), end: at(SUNDAY, "10:00") }];
    expect(isBookable(riyadh, query({ occupied }), at(SUNDAY, "09:30"))).toBe(false);
  });

  it("rejects bad durations loudly", () => {
    expect(() => availableSlots(riyadh, query({ durationMinutes: 0 }))).toThrow(RangeError);
  });
});
