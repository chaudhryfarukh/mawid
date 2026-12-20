import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Check, ChevronBack, ChevronForward, Clock } from "@/components/icons";
import { SiteHeader } from "@/components/site-header";
import { isLocale, type Locale } from "@/i18n/config";
import { dayParts, fill, formatDay, formatMinutes, formatNumber, formatPrice, formatTime, plural, zoneLabel } from "@/i18n/format";
import { messages, type Messages } from "@/i18n/messages";
import { localeAndMessages } from "@/i18n/server";
import { bookingWindow, type DayAvailability } from "@/lib/availability";
import { addDays, instantToCivil, isCivilDate, type CivilDate } from "@/lib/time";
import { availabilityFor, rulesFor } from "@/server/booking";
import { bookingCatalog, findClinicBySlug } from "@/server/clinics";
import type { Clinic } from "@/server/schema";
import { book } from "./actions";
import { BookingForm, type SlotGroup } from "./booking-form";
import { ClinicHeader } from "./clinic-header";

const DAYS_PER_PAGE = 14;

export async function generateMetadata({ params }: PageProps<"/[locale]/c/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  const clinic = await findClinicBySlug(slug);
  if (!clinic || !isLocale(locale)) return {};
  return { title: fill(messages(locale).home.bookAt, { clinic: locale === "ar" ? clinic.nameAr : clinic.nameEn }) };
}

export default async function ClinicPage({ params, searchParams }: PageProps<"/[locale]/c/[slug]">) {
  const { locale, m } = await localeAndMessages();

  return (
    <>
      <SiteHeader locale={locale} m={m} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <Suspense fallback={<BookingSkeleton label={m.common.loading} />}>
          <Booking locale={locale} m={m} params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

type Query = Record<string, string | string[] | undefined>;
const one = (q: Query, key: string) => (typeof q[key] === "string" ? (q[key] as string) : undefined);

async function Booking({
  locale,
  m,
  params,
  searchParams,
}: {
  locale: Locale;
  m: Messages;
  params: Promise<{ slug: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  await connection();
  const clinic = await findClinicBySlug(slug);
  if (!clinic) notFound();

  const now = new Date();
  const catalog = await bookingCatalog(clinic.id);
  const service = catalog.services.find((s) => s.id === one(query, "service"));
  const offering = service ? catalog.practitioners.filter((p) => p.serviceIds.includes(service.id)) : [];
  // With a single practitioner there is nothing to choose.
  const practitioner = offering.find((p) => p.id === one(query, "practitioner")) ?? (offering.length === 1 ? offering[0] : undefined);
  const ar = locale === "ar";
  const base = `/${locale}/c/${slug}`;
  const href = (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
    return `${base}?${qs}`;
  };

  return (
    <div className="space-y-8">
      <ClinicHeader clinic={clinic} locale={locale}>
        <p className="inline-flex items-center gap-1.5 text-sm text-muted">
          <Clock width={16} height={16} />
          {fill(m.booking.timesIn, { zone: zoneLabel(clinic.timeZone, locale, now) })}
        </p>
      </ClinicHeader>

      <h2 className="sr-only">{m.booking.title}</h2>

      <Step n={1} title={m.booking.stepService} locale={locale}>
        {catalog.services.length === 0 ? (
          <p className="text-muted">{m.booking.noServices}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {catalog.services.map((s) => (
              <li key={s.id}>
                <Choice href={href({ service: s.id })} selected={s.id === service?.id}>
                  <span className="font-medium">{ar ? s.nameAr : s.nameEn}</span>
                  <span className="text-sm text-muted">
                    {formatMinutes(s.durationMinutes, locale)} · {formatPrice(s.priceMinor, clinic.currency, locale)}
                  </span>
                </Choice>
              </li>
            ))}
          </ul>
        )}
      </Step>

      {service && (
        <Step n={2} title={m.booking.stepPractitioner} locale={locale}>
          {offering.length === 0 ? (
            <p className="text-muted">{m.booking.noPractitioners}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {offering.map((p) => (
                <li key={p.id}>
                  <Choice href={href({ service: service.id, practitioner: p.id })} selected={p.id === practitioner?.id}>
                    <span className="font-medium">{ar ? p.nameAr : p.nameEn}</span>
                    <span className="text-sm text-muted">{ar ? p.titleAr : p.titleEn}</span>
                  </Choice>
                </li>
              ))}
            </ul>
          )}
        </Step>
      )}

      {service && practitioner && (
        <Availability
          clinic={clinic}
          locale={locale}
          m={m}
          now={now}
          serviceId={service.id}
          practitionerId={practitioner.id}
          from={one(query, "from")}
          day={one(query, "day")}
          href={(extra) => href({ service: service.id, practitioner: practitioner.id, ...extra })}
        />
      )}
    </div>
  );
}

async function Availability({
  clinic,
  locale,
  m,
  now,
  serviceId,
  practitionerId,
  from: requestedFrom,
  day: requestedDay,
  href,
}: {
  clinic: Clinic;
  locale: Locale;
  m: Messages;
  now: Date;
  serviceId: string;
  practitionerId: string;
  from?: string;
  day?: string;
  href: (extra: Record<string, string | undefined>) => string;
}) {
  const window = bookingWindow(rulesFor(clinic), now);
  const from =
    requestedFrom && isCivilDate(requestedFrom) && requestedFrom >= window.first && requestedFrom <= window.last
      ? requestedFrom
      : window.first;
  const to = addDays(from, DAYS_PER_PAGE - 1);
  const days = (await availabilityFor(clinic, { serviceId, practitionerId, from, to, now })) ?? [];

  const selected: DayAvailability | undefined =
    days.find((d) => d.date === requestedDay && d.slots.length > 0) ?? days.find((d) => d.slots.length > 0);
  const previous = from > window.first ? addDays(from, -DAYS_PER_PAGE) : undefined;
  const next = to < window.last ? addDays(from, DAYS_PER_PAGE) : undefined;

  return (
    <>
      <Step n={3} title={m.booking.stepDay} locale={locale}>
        <div className="space-y-3">
          <ol className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2">
            {days.map((d) => (
              <li key={d.date} className="snap-start">
                <DayChip
                  date={d.date}
                  count={d.slots.length}
                  locale={locale}
                  m={m}
                  selected={d.date === selected?.date}
                  href={href({ from, day: d.date })}
                />
              </li>
            ))}
          </ol>
          <div className="flex justify-between text-sm">
            {previous ? (
              <Link href={href({ from: previous < window.first ? window.first : previous })} className="inline-flex items-center gap-1 font-medium text-brand-700">
                <ChevronBack width={16} height={16} />
                {m.booking.earlierDays}
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={href({ from: next })} className="inline-flex items-center gap-1 font-medium text-brand-700">
                {m.booking.laterDays}
                <ChevronForward width={16} height={16} />
              </Link>
            )}
          </div>
        </div>
      </Step>

      <Step n={4} title={m.booking.stepTime} locale={locale}>
        {selected ? (
          <div className="space-y-4">
            <p className="font-medium">{formatDay(selected.date, locale)}</p>
            <BookingForm
              action={book.bind(null, locale, clinic.slug)}
              groups={groupSlots(selected, clinic.timeZone, locale, m)}
              serviceId={serviceId}
              practitionerId={practitionerId}
              requestId={randomUUID()}
              labels={{
                legend: m.booking.stepTime,
                name: m.booking.name,
                phone: m.booking.phone,
                phoneHint: m.booking.phoneHint,
                email: m.booking.email,
                optional: m.common.optional,
                submit: m.booking.submit,
                submitting: m.booking.submitting,
                errors: {
                  ...m.errors,
                  taken: m.booking.taken,
                  unavailable: m.booking.unavailable,
                  notFound: m.booking.notFound,
                  pickTime: m.booking.pickTime,
                },
              }}
            />
          </div>
        ) : (
          <p className="text-muted">{m.booking.noSlotsRange}</p>
        )}
      </Step>
    </>
  );
}

function groupSlots(day: DayAvailability, timeZone: string, locale: Locale, m: Messages): SlotGroup[] {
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

function Step({ n, title, locale, children }: { n: number; title: string; locale: Locale; children: React.ReactNode }) {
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

function Choice({ href, selected, children }: { href: string; selected: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={selected ? "true" : undefined}
      className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-xs hover:border-brand-500 aria-[current=true]:border-brand-700 aria-[current=true]:ring-1 aria-[current=true]:ring-brand-700"
    >
      <span className="flex flex-col">{children}</span>
      {selected && <Check className="shrink-0 text-brand-700" />}
    </Link>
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
  const label = `${formatDay(date, locale)}: ${plural(m.booking.freeTimes, count, locale)}`;
  const body = (
    <>
      <span className="text-xs">{parts.weekday}</span>
      <span className="text-lg font-semibold tabular-nums">{parts.day}</span>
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

function BookingSkeleton({ label }: { label: string }) {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="h-8 w-2/3 rounded bg-stone-200" />
      <div className="h-4 w-1/2 rounded bg-stone-200" />
      <div className="grid gap-2 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-16 rounded-xl bg-stone-200" />
        ))}
      </div>
    </div>
  );
}
