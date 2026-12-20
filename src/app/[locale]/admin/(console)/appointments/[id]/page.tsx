import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, dangerButtonClass, secondaryButtonClass } from "@/components/form";
import { ChevronBack } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { formatDateTime, formatMinutes, formatPrice } from "@/i18n/format";
import { formatPhone } from "@/lib/phone";
import { localeAndMessages } from "@/i18n/server";
import { instantToCivil } from "@/lib/time";
import { findAppointment, type Attendance } from "@/server/booking";
import { requireSession } from "@/server/session";
import { cancelAsStaff, markAttendance } from "../../../actions";
import { StatusBadge } from "../../status-badge";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function AppointmentAdminPage({ params }: PageProps<"/[locale]/admin/appointments/[id]">) {
  const { locale, m } = await localeAndMessages();
  const { clinic } = await requireSession(locale);
  const { id } = await params;
  const row = UUID.test(id) ? await findAppointment(clinic.id, id) : null;
  if (!row) notFound();

  const { appointment: a, service, practitioner } = row;
  const ar = locale === "ar";
  const cancelled = a.status === "cancelled";
  const day = instantToCivil(a.startsAt, clinic.timeZone).date;
  const t = m.appointmentAdmin;
  const started = a.startsAt <= new Date();
  const attendance: { status: Attendance; label: string }[] = [
    { status: "completed" as const, label: t.markCompleted },
    { status: "no_show" as const, label: t.markNoShow },
    { status: "booked" as const, label: t.undoAttendance },
  ].filter((o) => o.status !== a.status);

  const rows: [string, React.ReactNode][] = [
    [m.appointment.when, formatDateTime(a.startsAt, locale, clinic.timeZone)],
    [
      m.appointment.service,
      `${ar ? service.nameAr : service.nameEn} · ${formatMinutes(service.durationMinutes, locale)} · ${formatPrice(service.priceMinor, clinic.currency, locale)}`,
    ],
    [m.appointment.practitioner, ar ? practitioner.nameAr : practitioner.nameEn],
    [t.patient, a.patientName],
    [t.phone, <a key="phone" href={`tel:${a.patientPhone}`} className="ltr-value text-brand-800 underline-offset-4 hover:underline">{formatPhone(a.patientPhone)}</a>],
    [t.email, a.patientEmail ? <span key="email" className="ltr-value">{a.patientEmail}</span> : "—"],
    [t.status, <StatusBadge key="status" status={a.status} label={m.status[a.status]} />],
    [t.bookedAt, formatDateTime(a.createdAt, locale, clinic.timeZone)],
  ];

  return (
    <div className="max-w-2xl space-y-6">
      <Link href={`/${locale}/admin?date=${day}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700">
        <ChevronBack width={16} height={16} />
        {t.backToSchedule}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t.title} <span className="ltr-value font-mono">{a.reference}</span>
      </h1>

      {cancelled && <Alert tone="info">{t.alreadyCancelled}</Alert>}

      <dl className="divide-y divide-line rounded-xl border border-line bg-white">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-1 px-4 py-3 sm:grid-cols-3">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="sm:col-span-2">{value}</dd>
          </div>
        ))}
      </dl>

      {!cancelled && started && (
        <section aria-labelledby="attendance" className="space-y-3">
          <h2 id="attendance" className="font-semibold">
            {t.attendance}
          </h2>
          <div className="flex flex-wrap gap-2">
            {attendance.map((o) => (
              <form key={o.status} action={markAttendance.bind(null, locale, a.id, o.status)}>
                <SubmitButton label={o.label} pendingLabel={m.common.saving} className={secondaryButtonClass} />
              </form>
            ))}
          </div>
        </section>
      )}

      {a.status === "booked" && (
        <form action={cancelAsStaff.bind(null, locale, a.id)}>
          <SubmitButton label={t.cancel} pendingLabel={m.appointment.cancelling} className={dangerButtonClass} />
        </form>
      )}
    </div>
  );
}
