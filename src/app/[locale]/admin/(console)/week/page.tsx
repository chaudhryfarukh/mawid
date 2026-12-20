import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { secondaryButtonClass } from "@/components/form";
import { ChevronBack, ChevronForward } from "@/components/icons";
import { dayParts, fill, firstDayOfWeek, formatDay, formatDayRange, formatTime, plural, zoneLabel } from "@/i18n/format";
import { messages } from "@/i18n/messages";
import { currentLocale, localeAndMessages } from "@/i18n/server";
import { addDays, isCivilDate, startOfWeek, todayIn } from "@/lib/time";
import { weekSchedule } from "@/server/schedule";
import { requireSession } from "@/server/session";
import { StatusBadge } from "../status-badge";
import { TimeGrid } from "../time-grid";
import { ViewSwitch } from "../view-switch";

export async function generateMetadata(): Promise<Metadata> {
  return { title: messages(await currentLocale()).schedule.weekView };
}

export default async function WeekPage({ searchParams }: PageProps<"/[locale]/admin/week">) {
  const { locale, m } = await localeAndMessages();
  const { clinic } = await requireSession(locale);
  await connection();

  const query = await searchParams;
  const today = todayIn(clinic.timeZone, new Date());
  const requested = typeof query.date === "string" && isCivilDate(query.date) ? query.date : today;
  const from = startOfWeek(requested, firstDayOfWeek(clinic.country));
  const week = await weekSchedule(clinic, from, typeof query.practitioner === "string" ? query.practitioner : undefined);
  const ar = locale === "ar";
  const base = `/${locale}/admin`;
  const weekHref = (date: string, practitionerId = week.practitioner?.id) =>
    `${base}/week?${new URLSearchParams({ date, ...(practitionerId ? { practitioner: practitionerId } : {}) })}`;
  const t = m.schedule;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{formatDayRange(from, addDays(from, 6), locale)}</h1>
          <p className="text-sm text-muted">{fill(t.clinicTime, { zone: zoneLabel(clinic.timeZone, locale, new Date()) })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={weekHref(addDays(from, -7))} className={secondaryButtonClass} aria-label={t.previousWeek}>
            <ChevronBack />
          </Link>
          <Link href={weekHref(today)} className={secondaryButtonClass} aria-current={from === startOfWeek(today, firstDayOfWeek(clinic.country)) ? "date" : undefined}>
            {t.thisWeek}
          </Link>
          <Link href={weekHref(addDays(from, 7))} className={secondaryButtonClass} aria-label={t.nextWeek}>
            <ChevronForward />
          </Link>
          <ViewSwitch
            current="week"
            dayHref={`${base}?date=${from <= today && today <= addDays(from, 6) ? today : from}`}
            weekHref={weekHref(from)}
            labels={{ views: t.views, day: t.dayView, week: t.weekView }}
          />
        </div>
      </div>

      {!week.practitioner ? (
        <p className="rounded-xl border border-line bg-white p-6 text-muted">{t.noPractitioners}</p>
      ) : (
        <>
          <nav aria-label={t.practitionerFilter}>
            <ul className="flex flex-wrap gap-1 text-sm">
              {week.practitioners
                .filter((p) => p.active || p.id === week.practitioner!.id)
                .map((p) => (
                  <li key={p.id}>
                    <Link
                      href={weekHref(from, p.id)}
                      aria-current={p.id === week.practitioner!.id ? "page" : undefined}
                      className="block rounded-lg border border-line bg-white px-3 py-1.5 font-medium text-muted hover:text-ink aria-[current=page]:border-brand-700 aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-800"
                    >
                      {ar ? p.nameAr : p.nameEn}
                    </Link>
                  </li>
                ))}
            </ul>
          </nav>

          <div className="hidden md:block">
            <TimeGrid
              label={t.weekCalendarLabel}
              // Seven days have to fit a laptop screen without scrolling.
              columnWidth="8rem"
              columns={week.days.map((d) => {
                const parts = dayParts(d.date, locale);
                return {
                  ...d,
                  key: d.date,
                  header: (
                    <Link
                      href={`${base}?date=${d.date}`}
                      aria-current={d.date === today ? "date" : undefined}
                      className="flex items-baseline gap-1.5 hover:underline aria-[current=date]:text-brand-700"
                    >
                      <span className="font-normal text-muted">{parts.weekday}</span>{" "}
                      <span className="tabular-nums">{parts.day}</span>{" "}
                      <span className="sr-only">{parts.month}</span>
                    </Link>
                  ),
                };
              })}
              timeZone={clinic.timeZone}
              locale={locale}
              m={m}
            />
          </div>

          <section aria-labelledby="week-agenda" className="space-y-4">
            <h2 id="week-agenda" className="text-lg font-semibold">
              {t.weekAgenda}
            </h2>
            {week.days.every((d) => d.appointments.length === 0) ? (
              <p className="text-muted">{plural(m.schedule.appointments, 0, locale)}</p>
            ) : (
              week.days
                .filter((d) => d.appointments.length > 0)
                .map((d) => (
                  <div key={d.date} className="space-y-2">
                    <h3 className="text-sm font-semibold text-muted">{formatDay(d.date, locale)}</h3>
                    <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
                      {d.appointments.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                          <span className="w-24 shrink-0 tabular-nums">{formatTime(a.start, locale, clinic.timeZone)}</span>
                          <Link href={`${base}/appointments/${a.id}`} className="font-medium text-brand-800 underline-offset-4 hover:underline">
                            {a.patientName}
                          </Link>
                          <span className="text-muted">{ar ? a.serviceAr : a.serviceEn}</span>
                          <span className="ms-auto">
                            <StatusBadge status={a.status} label={m.status[a.status]} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
