import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Alert, secondaryButtonClass } from "@/components/form";
import { Check } from "@/components/icons";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { formatDateTime, formatMinutes, formatPrice, zoneLabel } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import { localeAndMessages } from "@/i18n/server";
import { verifyAppointmentToken } from "@/lib/tokens";
import { findAppointment } from "@/server/booking";
import { findClinicBySlug } from "@/server/clinics";
import { env } from "@/server/env";
import { cancelByPatient } from "../../actions";
import { ClinicHeader } from "../../clinic-header";
import { CancelForm } from "./cancel-form";

// The URL is a credential; keep it out of search engines and Referer headers.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function AppointmentPage({ params, searchParams }: PageProps<"/[locale]/c/[slug]/a/[token]">) {
  const { locale, m } = await localeAndMessages();
  return (
    <>
      <SiteHeader locale={locale} m={m} />
      <main id="main" className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-10">
        <Suspense fallback={<p className="text-muted">{m.common.loading}</p>}>
          <AppointmentDetails locale={locale} m={m} params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function AppointmentDetails({
  locale,
  m,
  params,
  searchParams,
}: {
  locale: Locale;
  m: Messages;
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug, token }, query] = await Promise.all([params, searchParams]);
  await connection();
  const appointmentId = verifyAppointmentToken(decodeURIComponent(token), env().APP_SECRET);
  const clinic = appointmentId ? await findClinicBySlug(slug) : null;
  const row = clinic && appointmentId ? await findAppointment(clinic.id, appointmentId) : null;
  if (!clinic || !row) notFound();

  const { appointment, service, practitioner } = row;
  const ar = locale === "ar";
  const cancelled = appointment.status === "cancelled";
  const now = new Date();

  return (
    <div className="space-y-8">
      <ClinicHeader clinic={clinic} locale={locale} />

      <section aria-labelledby="status" className="space-y-6 rounded-2xl border border-line bg-white p-6 shadow-xs">
        <div className="flex items-start gap-3">
          {!cancelled && (
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-800">
              <Check />
            </span>
          )}
          <div>
            <h2 id="status" className="text-xl font-semibold">
              {cancelled ? m.appointment.cancelledTitle : m.appointment.bookedTitle}
            </h2>
            {!cancelled && <p className="text-sm text-muted">{m.appointment.keepLink}</p>}
          </div>
        </div>

        {cancelled && appointment.cancelledAt && <Alert tone="info">{m.appointment.cancelledNotice}</Alert>}
        {!cancelled && query.moved === "1" && <Alert tone="success">{m.appointment.moved}</Alert>}

        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-sm text-muted">{m.appointment.reference}</dt>
            <dd className="text-2xl font-semibold tracking-widest">
              <span className="ltr-value" data-testid="reference">
                {appointment.reference}
              </span>
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-sm text-muted">{m.appointment.when}</dt>
            <dd className="font-medium">
              <time dateTime={appointment.startsAt.toISOString()}>
                {formatDateTime(appointment.startsAt, locale, clinic.timeZone)}
              </time>
              <span className="block text-sm font-normal text-muted">{zoneLabel(clinic.timeZone, locale, appointment.startsAt)}</span>
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">{m.appointment.service}</dt>
            <dd className="font-medium">
              {ar ? service.nameAr : service.nameEn}
              <span className="block text-sm font-normal text-muted">
                {formatMinutes(service.durationMinutes, locale)} · {formatPrice(service.priceMinor, clinic.currency, locale)}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">{m.appointment.practitioner}</dt>
            <dd className="font-medium">{ar ? practitioner.nameAr : practitioner.nameEn}</dd>
          </div>
        </dl>

        {!cancelled && appointment.startsAt > now && (
          <div className="flex flex-wrap items-start gap-3">
            <Link href={`/${locale}/c/${slug}/a/${token}/reschedule`} className={secondaryButtonClass}>
              {m.appointment.reschedule}
            </Link>
            <CancelForm
              action={cancelByPatient.bind(null, slug, decodeURIComponent(token))}
              labels={{ cancel: m.appointment.cancel, cancelling: m.appointment.cancelling, tooLate: m.appointment.tooLate }}
            />
          </div>
        )}
      </section>

      <Link href={`/${locale}/c/${slug}`} className="inline-block font-medium text-brand-700 underline underline-offset-4">
        {m.appointment.bookAnother}
      </Link>
    </div>
  );
}
