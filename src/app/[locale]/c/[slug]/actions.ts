"use server";

import type { CountryCode } from "libphonenumber-js";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { Locale } from "@/i18n/config";
import { clientAddress } from "@/lib/rate-limit";
import { signAppointmentToken, verifyAppointmentToken } from "@/lib/tokens";
import { bookingSchema, fieldErrors, HONEYPOT_FIELD } from "@/lib/validation";
import { PATIENT } from "@/server/audit";
import { cancelAppointment, createBooking, rescheduleAppointment } from "@/server/booking";
import { findClinicBySlug } from "@/server/clinics";
import { env } from "@/server/env";
import { consume, limits } from "@/server/limits";
import { log } from "@/server/log";
import { sendConfirmation } from "@/server/mail/confirmations";

export interface BookingFormState {
  error?: "taken" | "unavailable" | "notFound" | "pickTime" | "rateLimited" | "generic";
  fields?: Record<string, string>;
  /** Echoed back so a failed submit doesn't wipe what the patient typed. */
  values?: { patientName: string; patientPhone: string; patientEmail: string; start: string };
}

const text = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};

export async function book(locale: Locale, slug: string, _prev: BookingFormState, form: FormData): Promise<BookingFormState> {
  const clinic = await findClinicBySlug(slug);
  if (!clinic) return { error: "notFound" };

  if (text(form, HONEYPOT_FIELD)) {
    log.warn("booking honeypot filled", { clinic: slug });
    return { error: "generic" };
  }

  // Counted before validation, so hammering the form with junk is limited too.
  const address = clientAddress((await headers()).get("x-forwarded-for"), env().PROXY_HOPS);
  if (!(await consume(limits.bookingPerAddress, address)).allowed) {
    log.warn("booking rate limited", { clinic: slug, by: "address" });
    return { error: "rateLimited" };
  }

  const raw = {
    serviceId: text(form, "serviceId"),
    practitionerId: text(form, "practitionerId"),
    start: text(form, "start"),
    requestId: text(form, "requestId"),
    patientName: text(form, "patientName"),
    patientPhone: text(form, "patientPhone"),
    patientEmail: text(form, "patientEmail"),
  };
  const values = { patientName: raw.patientName, patientPhone: raw.patientPhone, patientEmail: raw.patientEmail, start: raw.start };
  if (!raw.start) return { error: "pickTime", values };

  const parsed = bookingSchema(clinic.country as CountryCode).safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  // Keyed on the normalised number, so "05x" and "+9665x" count as one.
  if (!(await consume(limits.bookingPerPhone, parsed.data.patientPhone)).allowed) {
    log.warn("booking rate limited", { clinic: slug, by: "phone" });
    return { error: "rateLimited", values };
  }

  const { start, ...rest } = parsed.data;
  const result = await createBooking(clinic, { ...rest, startsAt: start, locale });
  if (!result.ok) {
    // Re-render the page so the slot list reflects what is free now.
    refresh();
    return { error: result.reason === "not_found" ? "notFound" : result.reason, values: { ...values, start: "" } };
  }

  // A resubmitted form already had its email.
  if (!result.duplicate) after(() => sendConfirmation(clinic, result.appointment.id, "booked"));
  redirect(`/${locale}/c/${slug}/a/${signAppointmentToken(result.appointment.id, env().APP_SECRET)}`);
}

export interface CancelFormState {
  outcome?: "cancelled" | "too_late";
}

export async function cancelByPatient(slug: string, token: string, _prev: CancelFormState): Promise<CancelFormState> {
  const clinic = await findClinicBySlug(slug);
  const appointmentId = verifyAppointmentToken(token, env().APP_SECRET);
  if (!clinic || !appointmentId) return {};

  const result = await cancelAppointment(clinic.id, appointmentId, PATIENT);
  refresh();
  switch (result) {
    case "cancelled":
    case "already_cancelled":
      return { outcome: "cancelled" };
    case "too_late":
      return { outcome: "too_late" };
    case "not_found":
      return {};
  }
}

export interface RescheduleFormState {
  error?: "taken" | "unavailable" | "closed" | "pickTime";
}

const startSchema = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export async function rescheduleByPatient(
  locale: Locale,
  slug: string,
  token: string,
  _prev: RescheduleFormState,
  form: FormData,
): Promise<RescheduleFormState> {
  const clinic = await findClinicBySlug(slug);
  const appointmentId = verifyAppointmentToken(token, env().APP_SECRET);
  if (!clinic || !appointmentId) return { error: "closed" };

  const start = startSchema.safeParse(text(form, "start"));
  if (!start.success) return { error: "pickTime" };

  const result = await rescheduleAppointment(clinic, appointmentId, start.data);
  if (!result.ok) {
    refresh();
    return { error: result.reason === "not_found" ? "closed" : result.reason };
  }
  if (result.changed) after(() => sendConfirmation(clinic, appointmentId, "moved"));
  redirect(`/${locale}/c/${slug}/a/${token}?moved=1`);
}
