import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Alert } from "@/components/form";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { formatDateTime, formatDay, zoneLabel } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import { localeAndMessages } from "@/i18n/server";
import { verifyAppointmentToken } from "@/lib/tokens";
import { findAppointment, rescheduleOptions, rulesFor } from "@/server/booking";
import { findClinicBySlug } from "@/server/clinics";
import { env } from "@/server/env";
import { rescheduleByPatient } from "../../../actions";
import { ClinicHeader } from "../../../clinic-header";
import { DayStrip, dayPage, groupSlots, pickDay, Step } from "../../../day-picker";
import { RescheduleForm } from "./reschedule-form";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ReschedulePage({ params, searchParams }: PageProps<"/[locale]/c/[slug]/a/[token]/reschedule">) {
  const { locale, m } = await localeAndMessages();
  return (
    <>
      <SiteHeader locale={locale} m={m} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <Suspense fallback={<p className="text-muted">{m.common.loading}</p>}>
          <Reschedule locale={locale} m={m} params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

type Query = Record<string, string | string[] | undefined>;
const one = (q: Query, key: string) => (typeof q[key] === "string" ? (q[key] as string) : undefined);

async function Reschedule({
  locale,
  m,
  params,
  searchParams,
}: {
  locale: Locale;
  m: Messages;
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ slug, token: rawToken }, query] = await Promise.all([params, searchParams]);
  await connection();
  const token = decodeURIComponent(rawToken);
  const appointmentId = verifyAppointmentToken(token, env().APP_SECRET);
  const clinic = appointmentId ? await findClinicBySlug(slug) : null;
  const row = clinic && appointmentId ? await findAppointment(clinic.id, appointmentId) : null;
  if (!clinic || !row) notFound();

  const { appointment } = row;
  const now = new Date();
  const manage = `/${locale}/c/${slug}/a/${token}`;
  const t = m.reschedule;

  if (appointment.status !== "booked" || appointment.startsAt <= now) {
    return (
      <div className="space-y-6">
        <ClinicHeader clinic={clinic} locale={locale} />
        <Alert tone="info">{t.closed}</Alert>
        <Link href={manage} className="inline-block font-medium text-brand-700 underline underline-offset-4">
          {m.common.back}
        </Link>
      </div>
    );
  }

  const page = dayPage(rulesFor(clinic), now, one(query, "from"));
  const days = (await rescheduleOptions(clinic, appointment, { from: page.from, to: page.to, now })) ?? [];
  const selected = pickDay(days, one(query, "day"));
  const href = (extra: Record<string, string | undefined>) => {
    const qs = new URLSearchParams(Object.entries(extra).filter((e): e is [string, string] => !!e[1]));
    return `${manage}/reschedule?${qs}`;
  };

  return (
    <div className="space-y-8">
      <ClinicHeader clinic={clinic} locale={locale}>
        <p className="text-sm text-muted">{zoneLabel(clinic.timeZone, locale, now)}</p>
      </ClinicHeader>

      <div className="space-y-2">
        <h2 className="text-xl font-semibold">{t.title}</h2>
        <p className="text-sm text-muted">
          {t.current}:{" "}
          <time dateTime={appointment.startsAt.toISOString()} className="font-medium text-ink">
            {formatDateTime(appointment.startsAt, locale, clinic.timeZone)}
          </time>
        </p>
      </div>

      <Step n={1} title={t.stepDay} locale={locale}>
        <DayStrip days={days} page={page} selected={selected?.date} locale={locale} m={m} href={href} />
      </Step>

      <Step n={2} title={t.stepTime} locale={locale}>
        {selected ? (
          <div className="space-y-4">
            <p className="font-medium">{formatDay(selected.date, locale)}</p>
            <RescheduleForm
              action={rescheduleByPatient.bind(null, locale, slug, token)}
              groups={groupSlots(selected, clinic.timeZone, locale, m)}
              labels={{
                legend: t.stepTime,
                submit: t.submit,
                submitting: t.submitting,
                errors: { taken: t.taken, unavailable: t.unavailable, closed: t.closed, pickTime: t.pickTime },
              }}
            />
          </div>
        ) : (
          <p className="text-muted">{m.booking.noSlotsRange}</p>
        )}
      </Step>

      <Link href={manage} className="inline-block font-medium text-brand-700 underline underline-offset-4">
        {t.keep}
      </Link>
    </div>
  );
}
