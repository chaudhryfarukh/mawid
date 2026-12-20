import Link from "next/link";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { formatTime } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import { instantToCivil, wallTimeToMinutes, type CivilDate, type WallTime } from "@/lib/time";
import type { AppointmentStatus } from "@/server/schema";

const HOUR_REM = 5;
const remFor = (minutes: number) => `${(minutes / 60) * HOUR_REM}rem`;

export interface GridColumn {
  key: string;
  header: ReactNode;
  /** The clinic-local day this column shows, and its bounds as instants. */
  date: CivilDate;
  dayStart: Date;
  dayEnd: Date;
  hours: { start: WallTime; end: WallTime }[];
  timeOff: { id: string; start: Date; end: Date; reason: string }[];
  appointments: {
    id: string;
    status: AppointmentStatus;
    start: Date;
    end: Date;
    patientName: string;
    serviceEn: string;
    serviceAr: string;
  }[];
}

/**
 * Columns of clinic-local time: one per practitioner on the day view, one
 * per day on the week view. Visual only on wide screens; each page pairs it
 * with a list carrying the same data for small screens and assistive tech.
 */
export function TimeGrid({
  columns,
  label,
  columnWidth = "11rem",
  timeZone,
  locale,
  m,
}: {
  columns: GridColumn[];
  label: string;
  /** Minimum column width; the grid scrolls sideways below it. */
  columnWidth?: string;
  timeZone: string;
  locale: Locale;
  m: Messages;
}) {
  const ar = locale === "ar";

  // Minutes since local midnight, clamped to the column's day.
  const minuteOf = (instant: Date, column: GridColumn) => {
    if (instant <= column.dayStart) return 0;
    if (instant >= column.dayEnd) return 24 * 60;
    const local = instantToCivil(instant, timeZone);
    return local.date === column.date ? wallTimeToMinutes(local.time) : 24 * 60;
  };

  const marks = columns.flatMap((c) => [
    ...c.hours.flatMap((h) => [wallTimeToMinutes(h.start), wallTimeToMinutes(h.end)]),
    ...c.appointments.flatMap((a) => [minuteOf(a.start, c), minuteOf(a.end, c)]),
  ]);
  const first = Math.floor((marks.length ? Math.min(...marks) : 8 * 60) / 60) * 60;
  const last = Math.ceil((marks.length ? Math.max(...marks) : 18 * 60) / 60) * 60;
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first + i * 60);
  const height = remFor(last - first);
  const top = (minute: number) => remFor(Math.max(minute, first) - first);
  const span = (from: number, to: number) => remFor(Math.max(Math.min(to, last) - Math.max(from, first), 0));

  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white" role="region" aria-label={label} tabIndex={0}>
      <div className="grid min-w-max" style={{ gridTemplateColumns: `4rem repeat(${columns.length}, minmax(${columnWidth}, 1fr))` }}>
        <div className="sticky top-0 border-b border-line bg-white" />
        {columns.map((c) => (
          <div key={c.key} className="border-b border-s border-line px-3 py-2 text-sm font-semibold">
            {c.header}
          </div>
        ))}

        <div className="relative" style={{ height }} aria-hidden>
          {hours.map((h) => (
            <span key={h} className="absolute end-2 mt-1 text-xs text-muted tabular-nums" style={{ top: top(h) }}>
              {formatTime(new Date(Date.UTC(2000, 0, 1, h / 60)), locale, "UTC")}
            </span>
          ))}
        </div>

        {columns.map((c) => (
          <div
            key={c.key}
            className="relative border-s border-line bg-[repeating-linear-gradient(135deg,var(--color-stone-100)_0_6px,var(--color-stone-50)_6px_12px)]"
            style={{ height }}
          >
            {c.hours.map((h) => (
              <div
                key={h.start}
                className="absolute inset-x-0 bg-white"
                style={{ top: top(wallTimeToMinutes(h.start)), height: span(wallTimeToMinutes(h.start), wallTimeToMinutes(h.end)) }}
              />
            ))}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,var(--color-line)_1px,transparent_1px)]"
              style={{ backgroundSize: `100% ${HOUR_REM}rem` }}
            />
            {c.timeOff.map((t) => (
              <div
                key={t.id}
                className="absolute inset-x-1 rounded-md border border-dashed border-amber-300 bg-amber-50/80 px-2 py-1 text-xs text-amber-900"
                style={{ top: top(minuteOf(t.start, c)), height: span(minuteOf(t.start, c), minuteOf(t.end, c)) }}
              >
                {m.schedule.timeOff}
                {t.reason && `: ${t.reason}`}
              </div>
            ))}
            <ol>
              {c.appointments.map((a) => {
                const from = minuteOf(a.start, c);
                const to = minuteOf(a.end, c);
                // Two lines of text need roughly 35 minutes of height; shorter visits get one line.
                const compact = to - from < 35;
                const tone =
                  a.status === "no_show"
                    ? "border-amber-300 border-s-amber-500 bg-amber-50 hover:bg-amber-100"
                    : a.status === "completed"
                      ? "border-stone-300 border-s-stone-500 bg-stone-100 hover:bg-stone-200"
                      : "border-brand-200 border-s-brand-600 bg-brand-50 hover:bg-brand-100";
                return (
                  <li key={a.id} className="absolute inset-x-1" style={{ top: top(from), height: span(from, to) }}>
                    <Link
                      href={`/${locale}/admin/appointments/${a.id}`}
                      className={`h-full overflow-hidden rounded-md border border-s-4 px-2 text-xs leading-snug ${tone} ${compact ? "flex items-center gap-1.5" : "block py-1"}`}
                    >
                      <span className="flex min-w-0 gap-1.5">
                        <span className="shrink-0 font-semibold text-ink tabular-nums">{formatTime(a.start, locale, timeZone)}</span>
                        <span className={`truncate font-medium ${a.status === "no_show" ? "line-through" : ""}`}>{a.patientName}</span>
                        {a.status !== "booked" && <span className="sr-only">({m.status[a.status]})</span>}
                      </span>
                      <span className={`truncate text-muted ${compact ? "min-w-0" : "block"}`}>{ar ? a.serviceAr : a.serviceEn}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}
