"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { isLocale, type Locale } from "@/i18n/config";
import { clientAddress } from "@/lib/rate-limit";
import { zonedToInstant } from "@/lib/time";
import {
  bookingRulesSchema,
  fieldErrors,
  loginSchema,
  practitionerSchema,
  serviceSchema,
  timeOffSchema,
  weeklyHoursSchema,
} from "@/lib/validation";
import { authenticate } from "@/server/auth";
import type { Actor } from "@/server/audit";
import { cancelAppointment, recordAttendance, type Attendance } from "@/server/booking";
import {
  addTimeOff,
  createService,
  deleteTimeOff,
  replaceWorkingHours,
  savePractitioner,
  updateBookingRules,
  updateService,
} from "@/server/catalog";
import { env } from "@/server/env";
import { check, consume, limits } from "@/server/limits";
import { log } from "@/server/log";
import type { SessionContext } from "@/server/auth";
import { endSession, getSession, startSession } from "@/server/session";

/*
 * Every action re-reads the session and takes the clinic id from it, never
 * from the form. Owner-only actions check the role here as well as hiding
 * the UI, because a hidden link is not an authorization check.
 */

export interface FormState {
  ok?: boolean;
  error?: string;
  fields?: Record<string, string>;
}

const asLocale = (value: string): Locale => (isLocale(value) ? value : "en");

const text = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};

async function staffSession(locale: Locale) {
  const session = await getSession();
  if (!session) redirect(`/${locale}/admin/login`);
  return session;
}

const actorOf = (session: SessionContext): Actor => ({ kind: "staff", staffId: session.staff.id, name: session.staff.name });

async function ownerSession(locale: Locale) {
  const session = await staffSession(locale);
  return session.staff.role === "owner" ? session : null;
}

function invalid(error: z.ZodError): FormState {
  return { fields: fieldErrors(error) };
}

export async function signIn(localeParam: string, _prev: FormState, form: FormData): Promise<FormState> {
  const locale = asLocale(localeParam);
  const parsed = loginSchema.safeParse({ email: text(form, "email"), password: text(form, "password") });
  if (!parsed.success) return { error: "badCredentials" };

  // Only failures count, so a busy front desk signing in all day is never
  // locked out. The same answer for known and unknown emails keeps this
  // from revealing which accounts exist.
  const { email, password } = parsed.data;
  const address = clientAddress((await headers()).get("x-forwarded-for"), env().PROXY_HOPS);
  const verdicts = await Promise.all([
    check(limits.signInFailuresPerAddress, address),
    check(limits.signInFailuresPerEmail, email),
  ]);
  if (verdicts.some((v) => !v.allowed)) {
    log.warn("sign-in rate limited");
    return { error: "tooManyAttempts" };
  }

  const who = await authenticate(email, password);
  if (!who) {
    await Promise.all([consume(limits.signInFailuresPerAddress, address), consume(limits.signInFailuresPerEmail, email)]);
    return { error: "badCredentials" };
  }

  await startSession(who.id);
  redirect(`/${locale}/admin`);
}

export async function signOut(localeParam: string): Promise<void> {
  await endSession();
  redirect(`/${asLocale(localeParam)}/admin/login`);
}

export async function cancelAsStaff(localeParam: string, appointmentId: string): Promise<void> {
  const session = await staffSession(asLocale(localeParam));
  await cancelAppointment(session.clinic.id, appointmentId, actorOf(session));
  refresh();
}

export async function markAttendance(localeParam: string, appointmentId: string, status: Attendance): Promise<void> {
  const session = await staffSession(asLocale(localeParam));
  await recordAttendance(session.clinic.id, appointmentId, status, actorOf(session));
  refresh();
}

export async function saveService(
  localeParam: string,
  serviceId: string | null,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const locale = asLocale(localeParam);
  const session = await ownerSession(locale);
  if (!session) return { error: "forbidden" };

  const parsed = serviceSchema(session.clinic.currency).safeParse({
    nameEn: text(form, "nameEn"),
    nameAr: text(form, "nameAr"),
    durationMinutes: text(form, "durationMinutes"),
    bufferMinutes: text(form, "bufferMinutes"),
    price: text(form, "price"),
    active: text(form, "active"),
  });
  if (!parsed.success) return invalid(parsed.error);

  if (serviceId) {
    if (!(await updateService(session.clinic.id, serviceId, parsed.data, actorOf(session)))) return { error: "generic" };
  } else {
    await createService(session.clinic.id, parsed.data, actorOf(session));
  }
  redirect(`/${locale}/admin/services`);
}

export async function savePractitionerProfile(
  localeParam: string,
  practitionerId: string | null,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const locale = asLocale(localeParam);
  const session = await ownerSession(locale);
  if (!session) return { error: "forbidden" };

  const parsed = practitionerSchema.safeParse({
    nameEn: text(form, "nameEn"),
    nameAr: text(form, "nameAr"),
    titleEn: text(form, "titleEn"),
    titleAr: text(form, "titleAr"),
    active: text(form, "active"),
    serviceIds: form.getAll("serviceIds").filter((v) => typeof v === "string"),
  });
  if (!parsed.success) return invalid(parsed.error);

  const id = await savePractitioner(session.clinic.id, practitionerId, parsed.data, actorOf(session));
  if (!id) return { error: "generic" };
  if (!practitionerId) redirect(`/${locale}/admin/practitioners/${id}`);
  refresh();
  return { ok: true };
}

export async function saveHours(
  localeParam: string,
  practitionerId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await ownerSession(asLocale(localeParam));
  if (!session) return { error: "forbidden" };

  // Inputs are named d{weekday}w{window}start and ...end; a blank pair means closed.
  const windows: { weekday: number; start: string; end: string; field: string }[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    for (const w of [0, 1]) {
      const start = text(form, `d${weekday}w${w}start`);
      const end = text(form, `d${weekday}w${w}end`);
      if (start || end) windows.push({ weekday, start, end, field: `d${weekday}w${w}` });
    }
  }

  const parsed = weeklyHoursSchema.safeParse(windows.map(({ weekday, start, end }) => ({ weekday, start, end })));
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const index = issue.path[0];
      const field = typeof index === "number" ? windows[index]?.field : undefined;
      if (field) fields[field] ??= issue.message;
    }
    return { fields };
  }

  if (!(await replaceWorkingHours(session.clinic.id, practitionerId, parsed.data, actorOf(session)))) return { error: "generic" };
  refresh();
  return { ok: true };
}

export async function addTimeOffEntry(localeParam: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await staffSession(asLocale(localeParam));
  const parsed = timeOffSchema.safeParse({
    practitionerId: text(form, "practitionerId"),
    startDate: text(form, "startDate"),
    startTime: text(form, "startTime"),
    endDate: text(form, "endDate"),
    endTime: text(form, "endTime"),
    reason: text(form, "reason"),
  });
  if (!parsed.success) return invalid(parsed.error);

  const { timeZone } = session.clinic;
  const { practitionerId, startDate, startTime, endDate, endTime, reason } = parsed.data;
  const id = await addTimeOff(
    session.clinic.id,
    {
      practitionerId,
      startsAt: zonedToInstant(startDate, startTime, timeZone),
      endsAt: zonedToInstant(endDate, endTime, timeZone),
      reason,
    },
    actorOf(session),
  );
  if (!id) return { error: "unknownPractitioner" };
  refresh();
  return { ok: true };
}

export async function removeTimeOff(localeParam: string, timeOffId: string): Promise<void> {
  const session = await staffSession(asLocale(localeParam));
  await deleteTimeOff(session.clinic.id, timeOffId, actorOf(session));
  refresh();
}

export async function saveBookingRules(localeParam: string, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await ownerSession(asLocale(localeParam));
  if (!session) return { error: "forbidden" };

  const parsed = bookingRulesSchema.safeParse({
    slotIntervalMinutes: text(form, "slotIntervalMinutes"),
    minNoticeMinutes: text(form, "minNoticeMinutes"),
    maxAdvanceDays: text(form, "maxAdvanceDays"),
  });
  if (!parsed.success) return invalid(parsed.error);

  await updateBookingRules(session.clinic.id, parsed.data, actorOf(session));
  refresh();
  return { ok: true };
}
