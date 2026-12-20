/**
 * Bookable slot generation. Pure: no I/O, no clock reads. Callers pass `now`
 * and everything else in, which is what makes the DST and race-condition
 * cases testable.
 *
 * Interval semantics are half-open [start, end) throughout, the same as the
 * tstzrange '[)' used by the database exclusion constraint. An appointment
 * occupies its practitioner from `start` until `end + buffer`; two
 * appointments conflict when those occupied ranges overlap. Keeping this rule
 * identical to the constraint means the engine never offers a slot the
 * database would reject, except when someone else books it first.
 */

import {
  addDays,
  addMinutes,
  daysBetween,
  instantToCivil,
  todayIn,
  wallTimeToMinutes,
  weekdayOf,
  zonedToInstant,
  type CivilDate,
  type WallTime,
} from "./time";

export interface Interval {
  start: Date;
  end: Date;
}

export interface WorkingWindow {
  /** 0 = Sunday ... 6 = Saturday, in the clinic's time zone. */
  weekday: number;
  start: WallTime;
  end: WallTime;
}

export interface BookingRules {
  timeZone: string;
  /** Spacing between candidate start times. */
  slotIntervalMinutes: number;
  /** Earliest a patient may book, relative to now. */
  minNoticeMinutes: number;
  /** Latest clinic-local date a patient may book, counted from today. */
  maxAdvanceDays: number;
}

export interface SlotQuery {
  /** Inclusive clinic-local date range. */
  from: CivilDate;
  to: CivilDate;
  now: Date;
  durationMinutes: number;
  bufferMinutes: number;
  workingHours: readonly WorkingWindow[];
  /** Practitioner or clinic-wide time off. The appointment itself may not overlap it. */
  timeOff: readonly Interval[];
  /** Ranges already occupied by appointments, buffer included. */
  occupied: readonly Interval[];
}

export interface Slot {
  start: Date;
  /** When the patient is done; excludes the buffer. */
  end: Date;
}

export interface DayAvailability {
  date: CivilDate;
  slots: Slot[];
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

export function bookingWindow(rules: BookingRules, now: Date): { first: CivilDate; last: CivilDate } {
  const first = todayIn(rules.timeZone, now);
  return { first, last: addDays(first, rules.maxAdvanceDays) };
}

export function availableSlots(rules: BookingRules, query: SlotQuery): DayAvailability[] {
  if (query.durationMinutes <= 0) throw new RangeError("duration must be positive");
  if (rules.slotIntervalMinutes <= 0) throw new RangeError("slot interval must be positive");

  const window = bookingWindow(rules, query.now);
  const from = query.from < window.first ? window.first : query.from;
  const to = query.to > window.last ? window.last : query.to;
  const earliestStart = addMinutes(query.now, rules.minNoticeMinutes);

  const days: DayAvailability[] = [];
  for (let i = 0, n = daysBetween(from, to); i <= n; i++) {
    const date = addDays(from, i);
    days.push({ date, slots: slotsForDay(date, rules, query, earliestStart) });
  }
  return days;
}

function slotsForDay(date: CivilDate, rules: BookingRules, query: SlotQuery, earliestStart: Date): Slot[] {
  const weekday = weekdayOf(date);
  const windows = query.workingHours
    .filter((w) => w.weekday === weekday && wallTimeToMinutes(w.end) > wallTimeToMinutes(w.start))
    .map((w) => ({
      start: zonedToInstant(date, w.start, rules.timeZone),
      end: zonedToInstant(date, w.end, rules.timeZone),
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const slots: Slot[] = [];
  const seen = new Set<number>();

  for (const win of windows) {
    for (
      let start = win.start;
      addMinutes(start, query.durationMinutes) <= win.end;
      start = addMinutes(start, rules.slotIntervalMinutes)
    ) {
      if (start < earliestStart || seen.has(start.getTime())) continue;

      const visit = { start, end: addMinutes(start, query.durationMinutes) };
      const held = { start, end: addMinutes(visit.end, query.bufferMinutes) };

      if (query.timeOff.some((t) => overlaps(visit, t))) continue;
      if (query.occupied.some((o) => overlaps(held, o))) continue;

      seen.add(start.getTime());
      slots.push(visit);
    }
  }
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Whether `start` is exactly one of the slots the engine would offer. */
export function isBookable(rules: BookingRules, query: Omit<SlotQuery, "from" | "to">, start: Date): boolean {
  const { date } = instantToCivil(start, rules.timeZone);
  const [day] = availableSlots(rules, { ...query, from: date, to: date });
  return day?.slots.some((s) => s.start.getTime() === start.getTime()) ?? false;
}
