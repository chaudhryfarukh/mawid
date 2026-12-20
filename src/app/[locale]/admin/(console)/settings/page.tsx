import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Field, inputClass, secondaryButtonClass } from "@/components/form";
import { fill, formatDateTime, zoneLabel } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { addDays, todayIn, type CivilDate } from "@/lib/time";
import { recentActivity } from "@/server/audit";
import { requireSession } from "@/server/session";
import { saveBookingRules } from "../../actions";
import { describeActivity } from "./activity";
import { SettingsForm } from "./settings-form";

/** First and last day of the month containing `date`. */
function monthOf(date: CivilDate): { first: CivilDate; last: CivilDate } {
  const first = `${date.slice(0, 8)}01`;
  const nextFirst = `${addDays(first, 32).slice(0, 8)}01`;
  return { first, last: addDays(nextFirst, -1) };
}

export default async function SettingsPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  await connection();
  const now = new Date();
  const month = monthOf(todayIn(clinic.timeZone, now));
  const activity = await recentActivity(clinic.id);

  return (
    <div className="space-y-10">
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">{m.settings.title}</h1>
        <SettingsForm
          action={saveBookingRules.bind(null, locale)}
          initial={{
            slotIntervalMinutes: clinic.slotIntervalMinutes,
            minNoticeMinutes: clinic.minNoticeMinutes,
            maxAdvanceDays: clinic.maxAdvanceDays,
          }}
          labels={{
            slotInterval: m.settings.slotInterval,
            minNotice: m.settings.minNotice,
            minNoticeHint: m.settings.minNoticeHint,
            maxAdvance: m.settings.maxAdvance,
            maxAdvanceHint: m.settings.maxAdvanceHint,
            save: m.common.save,
            saving: m.common.saving,
            saved: m.common.saved,
            errors: m.errors,
          }}
        />
      </div>

      <section aria-labelledby="export" className="space-y-3">
        <div className="space-y-1">
          <h2 id="export" className="text-lg font-semibold">
            {m.export.title}
          </h2>
          <p className="max-w-2xl text-sm text-muted">{fill(m.export.hint, { zone: zoneLabel(clinic.timeZone, locale, now) })}</p>
        </div>
        {/* A plain GET form: the browser downloads the file and stays on this page. */}
        <form method="get" action={`/${locale}/admin/export`} className="flex flex-wrap items-end gap-4">
          <Field id="export-from" label={m.export.from}>
            {(aria) => <input {...aria} type="date" name="from" required defaultValue={month.first} className={inputClass} />}
          </Field>
          <Field id="export-to" label={m.export.to}>
            {(aria) => <input {...aria} type="date" name="to" required defaultValue={month.last} className={inputClass} />}
          </Field>
          <button type="submit" className={secondaryButtonClass}>
            {m.export.download}
          </button>
        </form>
      </section>

      <section aria-labelledby="activity" className="space-y-3">
        <div className="space-y-1">
          <h2 id="activity" className="text-lg font-semibold">
            {m.activity.title}
          </h2>
          <p className="text-sm text-muted">{m.activity.intro}</p>
        </div>
        {activity.length === 0 ? (
          <p className="text-muted">{m.activity.none}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-stone-50 text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.activity.when}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.activity.who}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{m.activity.what}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {activity.map((row) => {
                  const { summary, notes } = describeActivity(row.entry, m, locale, clinic.timeZone);
                  const appointment = row.subjectId && row.action.startsWith("appointment.");
                  return (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{formatDateTime(row.createdAt, locale, clinic.timeZone)}</td>
                      <td className="px-4 py-2.5">{row.actorKind === "patient" ? m.activity.patient : row.actorName}</td>
                      <td className="px-4 py-2.5">
                        {appointment ? (
                          <Link
                            href={`/${locale}/admin/appointments/${row.subjectId}`}
                            className="text-brand-800 underline-offset-4 hover:underline"
                          >
                            {summary}
                          </Link>
                        ) : (
                          summary
                        )}
                        {notes.length > 0 && (
                          <ul className="mt-1 text-muted">
                            {notes.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
