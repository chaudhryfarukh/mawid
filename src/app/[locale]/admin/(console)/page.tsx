import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { inputClass, secondaryButtonClass } from "@/components/form";
import { ChevronBack, ChevronForward } from "@/components/icons";
import { fill, formatDay, formatNumber, formatTime, plural, zoneLabel } from "@/i18n/format";
import { messages } from "@/i18n/messages";
import { currentLocale, localeAndMessages } from "@/i18n/server";
import { formatPhone } from "@/lib/phone";
import { addDays, isCivilDate, todayIn } from "@/lib/time";
import { daySchedule } from "@/server/schedule";
import type { AppointmentStatus } from "@/server/schema";
import { requireSession } from "@/server/session";
import { TimeGrid } from "./time-grid";
import { ViewSwitch } from "./view-switch";
import { StatusBadge } from "./status-badge";

const STATUSES: AppointmentStatus[] = ["booked", "completed", "no_show", "cancelled"];
type Filter = AppointmentStatus | "active";
const isFilter = (v: unknown): v is Filter => v === "active" || STATUSES.includes(v as AppointmentStatus);

export async function generateMetadata(): Promise<Metadata> {
  return { title: messages(await currentLocale()).admin.schedule };
}

export default async function SchedulePage({ searchParams }: PageProps<"/[locale]/admin">) {
  const { locale, m } = await localeAndMessages();
  const { clinic } = await requireSession(locale);
  await connection();

  const query = await searchParams;
  const requested = query.date;
  const today = todayIn(clinic.timeZone, new Date());
  const date = typeof requested === "string" && isCivilDate(requested) ? requested : today;
  const filter: Filter = isFilter(query.status) ? query.status : "active";
  const schedule = await daySchedule(clinic, date);
  const base = `/${locale}/admin`;
  const ar = locale === "ar";
  const practitionerName = new Map(schedule.practitioners.map((p) => [p.id, ar ? p.nameAr : p.nameEn]));
  const active = schedule.appointments.filter((a) => a.status !== "cancelled");
  const shown = filter === "active" ? active : schedule.appointments.filter((a) => a.status === filter);
  const filters = [
    { value: "active" as const, label: m.schedule.active, count: active.length },
    ...STATUSES.map((s) => ({ value: s, label: m.status[s], count: schedule.appointments.filter((a) => a.status === s).length })),
  ];
  const dayHref = (params: Record<string, string>) => `${base}?${new URLSearchParams({ date, ...params })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{formatDay(date, locale)}</h1>
          <p className="text-sm text-muted">
            {plural(m.schedule.appointments, active.length, locale)} ·{" "}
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
          <ViewSwitch
            current="day"
            dayHref={`${base}?date=${date}`}
            weekHref={`${base}/week?date=${date}`}
            labels={{ views: m.schedule.views, day: m.schedule.dayView, week: m.schedule.weekView }}
          />
        </div>
      </div>

      {schedule.columns.length === 0 ? (
        <p className="rounded-xl border border-line bg-white p-6 text-muted">{m.schedule.nobodyWorking}</p>
      ) : (
        <div className="hidden md:block">
          <TimeGrid
            label={m.schedule.calendarLabel}
            columns={schedule.columns.map((c) => ({
              ...c,
              key: c.id,
              header: ar ? c.nameAr : c.nameEn,
              date,
              dayStart: schedule.dayStart,
              dayEnd: schedule.dayEnd,
            }))}
            timeZone={clinic.timeZone}
            locale={locale}
            m={m}
          />
        </div>
      )}

      <section aria-labelledby="agenda" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="agenda" className="text-lg font-semibold">
            {m.schedule.agenda}
          </h2>
          <nav aria-label={m.schedule.filterLabel}>
            <ul className="flex flex-wrap gap-1 text-sm">
              {filters.map((f) => (
                <li key={f.value}>
                  <Link
                    href={f.value === "active" ? dayHref({}) : dayHref({ status: f.value })}
                    aria-current={f.value === filter ? "page" : undefined}
                    className="block rounded-lg px-2.5 py-1 font-medium text-muted hover:bg-stone-100 hover:text-ink aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-800"
                  >
                    {f.label} <span className="tabular-nums">({formatNumber(f.count, locale)})</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        {shown.length === 0 ? (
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
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.schedule.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((a) => (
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
                    <td className="px-4 py-2.5">
                      <StatusBadge status={a.status} label={m.status[a.status]} />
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
