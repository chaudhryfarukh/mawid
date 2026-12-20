/**
 * Civil (wall-clock) dates and times in an IANA time zone, built on Intl only.
 *
 * A CivilDate is "YYYY-MM-DD" and a WallTime is "HH:MM" with no zone attached;
 * they only become instants once paired with a clinic's time zone.
 */

export type CivilDate = string;
export type WallTime = string;

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WALL_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MINUTE = 60_000;
const DAY = 86_400_000;

export function isCivilDate(value: string): value is CivilDate {
  const m = CIVIL_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export function isWallTime(value: string): value is WallTime {
  return WALL_TIME.test(value);
}

export function wallTimeToMinutes(time: WallTime): number {
  const m = WALL_TIME.exec(time);
  if (!m) throw new RangeError(`invalid wall time: ${time}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToWallTime(minutes: number): WallTime {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function civilToUtcMs(date: CivilDate): number {
  const m = CIVIL_DATE.exec(date);
  if (!m) throw new RangeError(`invalid civil date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function utcMsToCivil(ms: number): CivilDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: CivilDate, days: number): CivilDate {
  return utcMsToCivil(civilToUtcMs(date) + days * DAY);
}

/** 0 = Sunday ... 6 = Saturday, matching Date#getDay. */
export function weekdayOf(date: CivilDate): number {
  return new Date(civilToUtcMs(date)).getUTCDay();
}

/** The first day of the week containing `date`, for a week starting on `firstDay` (0 = Sunday). */
export function startOfWeek(date: CivilDate, firstDay: number): CivilDate {
  return addDays(date, -((weekdayOf(date) - firstDay + 7) % 7));
}

export function daysBetween(from: CivilDate, to: CivilDate): number {
  return Math.round((civilToUtcMs(to) - civilToUtcMs(from)) / DAY);
}

// Building a DateTimeFormat is far more expensive than using one, and the
// availability engine converts thousands of instants per request.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock reading of `instant` in `timeZone`, as if that reading were UTC. */
function localMs(instant: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(instant))) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
}

/** UTC offset of `timeZone` at `instant`, in minutes (Riyadh: +180, Toronto in winter: -300). */
export function offsetMinutes(instant: Date, timeZone: string): number {
  const ms = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((localMs(ms, timeZone) - ms) / MINUTE);
}

/**
 * Resolve a wall-clock time in a zone to an instant.
 *
 * Uses the same disambiguation as Temporal's "compatible" mode: a time that
 * falls in a spring-forward gap is pushed later by the length of the gap
 * (02:30 becomes 03:30 in Toronto), and a time that occurs twice during a
 * fall-back overlap resolves to the earlier of the two.
 */
export function zonedToInstant(date: CivilDate, time: WallTime, timeZone: string): Date {
  const wall = civilToUtcMs(date) + wallTimeToMinutes(time) * MINUTE;
  // Probing a day either side assumes no zone changes offset twice within
  // 48 hours, which holds for every zone in the tz database today.
  const before = offsetMinutes(new Date(wall - DAY), timeZone);
  const after = offsetMinutes(new Date(wall + DAY), timeZone);

  const candidates = [wall - before * MINUTE, wall - after * MINUTE]
    .filter((utc) => localMs(utc, timeZone) === wall)
    .sort((a, b) => a - b);

  if (candidates.length > 0) return new Date(candidates[0]!);
  return new Date(wall - before * MINUTE);
}

export interface CivilDateTime {
  date: CivilDate;
  time: WallTime;
  weekday: number;
}

export function instantToCivil(instant: Date, timeZone: string): CivilDateTime {
  const local = localMs(instant.getTime(), timeZone);
  const date = utcMsToCivil(local);
  const minutes = Math.floor((local % DAY) / MINUTE);
  return { date, time: minutesToWallTime(minutes), weekday: new Date(local).getUTCDay() };
}

export function todayIn(timeZone: string, now: Date): CivilDate {
  return instantToCivil(now, timeZone).date;
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * MINUTE);
}
