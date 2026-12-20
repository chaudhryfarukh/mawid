import { connection } from "next/server";
import { secondaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import { fill, formatDateTime, zoneLabel } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { todayIn } from "@/lib/time";
import { listPractitioners, upcomingTimeOff } from "@/server/catalog";
import { requireSession } from "@/server/session";
import { addTimeOffEntry, removeTimeOff } from "../../actions";
import { TimeOffForm } from "./time-off-form";

export default async function TimeOffPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic } = await requireSession(locale);
  await connection();
  const now = new Date();
  const [entries, people] = await Promise.all([upcomingTimeOff(clinic.id, now), listPractitioners(clinic.id)]);
  const ar = locale === "ar";
  const name = new Map(people.map((p) => [p.id, ar ? p.nameAr : p.nameEn]));
  const tz = clinic.timeZone;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{m.timeOff.title}</h1>
        <p className="text-sm text-muted">{fill(m.timeOff.clinicTime, { zone: zoneLabel(tz, locale, now) })}</p>
      </div>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]">
        <section aria-labelledby="add-time-off" className="space-y-3">
          <h2 id="add-time-off" className="text-lg font-semibold">
            {m.timeOff.add}
          </h2>
          <TimeOffForm
            action={addTimeOffEntry.bind(null, locale)}
            practitioners={people.filter((p) => p.active).map((p) => ({ id: p.id, name: ar ? p.nameAr : p.nameEn }))}
            today={todayIn(tz, now)}
            labels={{
              who: m.timeOff.who,
              wholeClinic: m.timeOff.wholeClinic,
              startDate: m.timeOff.startDate,
              startTime: m.timeOff.startTime,
              endDate: m.timeOff.endDate,
              endTime: m.timeOff.endTime,
              reason: m.timeOff.reason,
              optional: m.common.optional,
              add: m.timeOff.add,
              saving: m.common.saving,
              saved: m.common.saved,
              errors: { ...m.errors, unknownPractitioner: m.timeOff.unknownPractitioner },
            }}
          />
        </section>
        <section aria-labelledby="upcoming" className="space-y-3">
          <h2 id="upcoming" className="text-lg font-semibold">
            {m.timeOff.upcoming}
          </h2>
          {entries.length === 0 ? (
            <p className="text-muted">{m.timeOff.none}</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-white">
              {entries.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-medium">{t.practitionerId ? name.get(t.practitionerId) : m.timeOff.wholeClinic}</p>
                    <p className="text-sm text-muted">
                      {formatDateTime(t.startsAt, locale, tz)} – {formatDateTime(t.endsAt, locale, tz)}
                    </p>
                    {t.reason && <p className="text-sm">{t.reason}</p>}
                  </div>
                  <form action={removeTimeOff.bind(null, locale, t.id)}>
                    <SubmitButton label={m.timeOff.remove} pendingLabel={m.common.saving} className={`${secondaryButtonClass} text-sm`} />
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
