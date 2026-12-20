import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { inputClass, secondaryButtonClass } from "@/components/form";
import { ChevronBack, ChevronForward } from "@/components/icons";
import { fill, formatDay, formatTime, plural, zoneLabel } from "@/i18n/format";
import { messages } from "@/i18n/messages";
import { currentLocale, localeAndMessages } from "@/i18n/server";
import { formatPhone } from "@/lib/phone";
import { addDays, isCivilDate, todayIn } from "@/lib/time";
import { daySchedule } from "@/server/schedule";
import { requireSession } from "@/server/session";
import { DayCalendar } from "./day-calendar";

export async function generateMetadata(): Promise<Metadata> {
  return { title: messages(await currentLocale()).admin.schedule };
}

export default async function SchedulePage({ searchParams }: PageProps<"/[locale]/admin">) {
  const { locale, m } = await localeAndMessages();
  const { clinic } = await requireSession(locale);
  await connection();

  const requested = (await searchParams).date;
  const today = todayIn(clinic.timeZone, new Date());
  const date = typeof requested === "string" && isCivilDate(requested) ? requested : today;
  const schedule = await daySchedule(clinic, date);
  const base = `/${locale}/admin`;
  const ar = locale === "ar";
  const practitionerName = new Map(schedule.columns.map((c) => [c.id, ar ? c.nameAr : c.nameEn]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{formatDay(date, locale)}</h1>
          <p className="text-sm text-muted">
            {plural(m.schedule.appointments, schedule.appointments.length, locale)} ·{" "}
            {fill(m.schedule.clinicTime, { zone: zoneLabel(clinic.timeZone, locale, schedule.dayStart) })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href={`${base}?date=${addDays(date, -1)}`} className={secondaryButtonClass} aria-label={m.schedule.previousDay}>
            <ChevronBack />
          </Link>
          <Link href={base} className={secondaryButtonClass} aria-current={date === today ? "date" : undefined}>
            {m.schedule.today}
          </Link>
          <Link href={`${base}?date=${addDays(date, 1)}`} className={secondaryButtonClass} aria-label={m.schedule.nextDay}>
            <ChevronForward />
          </Link>
          <form method="get" action={base} className="flex items-center gap-2">
            <label htmlFor="date" className="sr-only">
              {m.schedule.goToDate}
            </label>
            <input id="date" name="date" type="date" defaultValue={date} className={`${inputClass} w-auto py-1.5`} />
            <button type="submit" className={secondaryButtonClass}>
              {m.schedule.go}
            </button>
          </form>
        </div>
      </div>

      {schedule.columns.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-6 text-muted">{m.schedule.nobodyWorking}</p>
      ) : (
        <div className="hidden md:block">
          <DayCalendar schedule={schedule} timeZone={clinic.timeZone} locale={locale} m={m} />
        </div>
      )}

      <section aria-labelledby="agenda" className="space-y-3">
        <h2 id="agenda" className="text-lg font-semibold">
          {m.schedule.agenda}
        </h2>
        {schedule.appointments.length === 0 ? (
          <p className="text-muted">{plural(m.schedule.appointments, 0, locale)}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-stone-50 text-start text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.time}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.patient}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.service}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.practitioner}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.reference}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {schedule.appointments.map((a) => (
                  <tr key={a.id} className="hover:bg-stone-50">
                    <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                      {formatTime(a.start, locale, clinic.timeZone)}–{formatTime(a.end, locale, clinic.timeZone)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link href={`${base}/appointments/${a.id}`} className="font-medium text-brand-800 underline-offset-4 hover:underline">
                        {a.patientName}
                      </Link>
                      <span className="block text-muted">
                        <span className="ltr-value">{formatPhone(a.patientPhone)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5">{ar ? a.serviceAr : a.serviceEn}</td>
                    <td className="px-4 py-2.5">{practitionerName.get(a.practitionerId)}</td>
                    <td className="px-4 py-2.5 font-mono">
                      <span className="ltr-value">{a.reference}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
