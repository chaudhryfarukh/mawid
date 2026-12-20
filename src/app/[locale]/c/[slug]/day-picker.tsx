import Link from "next/link";
import { ChevronBack, ChevronForward } from "@/components/icons";
import type { Locale } from "@/i18n/config";
import { dayParts, formatNumber, formatTime, plural } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import { bookingWindow, type BookingRules, type DayAvailability } from "@/lib/availability";
import { addDays, instantToCivil, isCivilDate, type CivilDate } from "@/lib/time";
import type { SlotGroup } from "./slot-choices";

/*
 * The day strip and slot grouping shared by booking and rescheduling. Both
 * pages page through availability two weeks at a time with plain links.
 */

const DAYS_PER_PAGE = 14;

export interface DayPage {
  from: CivilDate;
  to: CivilDate;
  previous?: CivilDate;
  next?: CivilDate;
}

/** The two-week page starting at `requested`, clamped to the clinic's booking window. */
export function dayPage(rules: BookingRules, now: Date, requested: string | undefined): DayPage {
  const window = bookingWindow(rules, now);
  const from =
    requested && isCivilDate(requested) && requested >= window.first && requested <= window.last ? requested : window.first;
  const to = addDays(from, DAYS_PER_PAGE - 1);
  const previous = from > window.first ? addDays(from, -DAYS_PER_PAGE) : undefined;
  return {
    from,
    to,
    previous: previous && previous < window.first ? window.first : previous,
    next: to < window.last ? addDays(from, DAYS_PER_PAGE) : undefined,
  };
}

/** The requested day if it has free times, otherwise the first day that does. */
export function pickDay(days: DayAvailability[], requested: string | undefined): DayAvailability | undefined {
  return days.find((d) => d.date === requested && d.slots.length > 0) ?? days.find((d) => d.slots.length > 0);
}

export function DayStrip({
  days,
  page,
  selected,
  locale,
  m,
  href,
}: {
  days: DayAvailability[];
  page: DayPage;
  selected?: CivilDate;
  locale: Locale;
  m: Messages;
  href: (extra: { from: CivilDate; day?: CivilDate }) => string;
}) {
  return (
    <div className="space-y-3">
      <ol className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2">
        {days.map((d) => (
          <li key={d.date} className="snap-start">
            <DayChip
              date={d.date}
              count={d.slots.length}
              locale={locale}
              m={m}
              selected={d.date === selected}
              href={href({ from: page.from, day: d.date })}
            />
          </li>
        ))}
      </ol>
      <div className="flex justify-between text-sm">
        {page.previous ? (
          <Link href={href({ from: page.previous })} className="inline-flex items-center gap-1 font-medium text-brand-700">
            <ChevronBack width={16} height={16} />
            {m.booking.earlierDays}
          </Link>
        ) : (
          <span />
        )}
        {page.next && (
          <Link href={href({ from: page.next })} className="inline-flex items-center gap-1 font-medium text-brand-700">
            {m.booking.laterDays}
            <ChevronForward width={16} height={16} />
          </Link>
        )}
      </div>
    </div>
  );
}

function DayChip({
  date,
  count,
  locale,
  m,
  selected,
  href,
}: {
  date: CivilDate;
  count: number;
  locale: Locale;
  m: Messages;
  selected: boolean;
  href: string;
}) {
  const parts = dayParts(date, locale);
  // The name starts with the text on the chip, so voice control users can say what they see.
  const label = `${parts.weekday} ${parts.day} ${parts.month}: ${plural(m.booking.freeTimes, count, locale)}`;
  // The spaces don't render between flex items, but keep the text readable as "Sun 20 Dec" outside the layout.
  const body = (
    <>
      <span className="text-xs">{parts.weekday}</span>{" "}
      <span className="text-lg font-semibold tabular-nums">{parts.day}</span>{" "}
      <span className="text-xs">{parts.month}</span>
    </>
  );
  const shape = "flex w-16 flex-col items-center rounded-xl border px-2 py-2 leading-tight";

  if (count === 0) {
    return (
      <span role="link" aria-disabled="true" aria-label={label} className={`${shape} border-dashed border-line text-stone-400`}>
        {body}
      </span>
    );
  }
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      aria-current={selected ? "date" : undefined}
      className={`${shape} border-line bg-white hover:border-brand-500 aria-[current=date]:border-brand-700 aria-[current=date]:bg-brand-700 aria-[current=date]:text-white`}
    >
      {body}
    </Link>
  );
}

export function groupSlots(day: DayAvailability, timeZone: string, locale: Locale, m: Messages): SlotGroup[] {
  const groups: SlotGroup[] = [
    { label: m.booking.morning, slots: [] },
    { label: m.booking.afternoon, slots: [] },
    { label: m.booking.evening, slots: [] },
  ];
  for (const slot of day.slots) {
    const hour = Number(instantToCivil(slot.start, timeZone).time.slice(0, 2));
    const group = groups[hour < 12 ? 0 : hour < 17 ? 1 : 2]!;
    group.slots.push({ value: slot.start.toISOString(), label: formatTime(slot.start, locale, timeZone) });
  }
  return groups.filter((g) => g.slots.length > 0);
}

export function Step({ n, title, locale, children }: { n: number; title: string; locale: Locale; children: React.ReactNode }) {
  const id = `step-${n}`;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h3 id={id} className="flex items-center gap-2 text-lg font-semibold">
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-brand-100 text-sm text-brand-800">
          {formatNumber(n, locale)}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}
