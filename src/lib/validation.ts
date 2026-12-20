import type { CountryCode } from "libphonenumber-js";
import { z } from "zod";
import { toMinor } from "./money";
import { toE164 } from "./phone";
import { daysBetween, isCivilDate, isWallTime, wallTimeToMinutes } from "./time";

/*
 * Form schemas shared by server actions. Error messages are message keys,
 * not prose, so the action can render them in the visitor's language.
 */

const name = z.string().trim().min(2, "tooShort").max(100, "tooLong");
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const optionalText = (max: number) => z.string().trim().max(max, "tooLong").default("");
const civilDate = z.string().refine(isCivilDate, "invalidDate");
const wallTime = z.string().refine(isWallTime, "invalidTime");

/**
 * A booking form field hidden from people and assistive tech. Bots that fill
 * in every input give themselves away; the name is one browsers won't autofill.
 */
export const HONEYPOT_FIELD = "mw_extra";

export function bookingSchema(country: CountryCode) {
  return z.object({
    serviceId: z.uuid(),
    practitionerId: z.uuid(),
    start: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
    requestId: z.uuid(),
    patientName: name,
    patientPhone: z
      .string()
      .max(40, "invalidPhone")
      .transform((raw, ctx) => {
        const e164 = toE164(raw, country);
        if (!e164) {
          ctx.addIssue({ code: "custom", message: "invalidPhone" });
          return z.NEVER;
        }
        return e164;
      }),
    patientEmail: z
      .string()
      .trim()
      .max(254, "invalidEmail")
      .transform((v) => (v === "" ? null : v.toLowerCase()))
      .pipe(z.email("invalidEmail").nullable()),
  });
}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("invalidEmail")),
  password: z.string().min(1, "required").max(200),
});

/** Staff type prices in major units ("150", "95.50"); the output is in minor units. */
export function serviceSchema(currency: string) {
  return z
    .object({
      nameEn: name,
      nameAr: name,
      durationMinutes: z.coerce.number().int().min(5, "outOfRange").max(480, "outOfRange"),
      bufferMinutes: z.coerce.number().int().min(0, "outOfRange").max(120, "outOfRange"),
      price: z
        .string()
        .trim()
        .min(1, "required")
        .pipe(z.coerce.number<string>("invalidPrice").min(0, "outOfRange").max(1_000_000, "outOfRange"))
        .transform((amount, ctx) => {
          const minor = toMinor(amount, currency);
          if (minor === null) ctx.addIssue({ code: "custom", message: "invalidPrice" });
          return minor ?? z.NEVER;
        }),
      active: checkbox,
    })
    .transform(({ price, ...rest }) => ({ ...rest, priceMinor: price }));
}

export const practitionerSchema = z.object({
  nameEn: name,
  nameAr: name,
  titleEn: optionalText(80),
  titleAr: optionalText(80),
  active: checkbox,
  serviceIds: z.array(z.uuid()).max(100).default([]),
});

export const bookingRulesSchema = z.object({
  slotIntervalMinutes: z.coerce.number().int().min(5, "outOfRange").max(120, "outOfRange"),
  minNoticeMinutes: z.coerce.number().int().min(0, "outOfRange").max(10_080, "outOfRange"),
  maxAdvanceDays: z.coerce.number().int().min(1, "outOfRange").max(365, "outOfRange"),
});

const windowSchema = z.object({ weekday: z.number().int().min(0).max(6), start: wallTime, end: wallTime });

/** A week of working windows: each must end after it starts, and a day's windows may not overlap. */
export const weeklyHoursSchema = z.array(windowSchema).superRefine((windows, ctx) => {
  windows.forEach((w, i) => {
    if (wallTimeToMinutes(w.end) <= wallTimeToMinutes(w.start)) {
      ctx.addIssue({ code: "custom", message: "endBeforeStart", path: [i] });
    }
  });
  for (let day = 0; day < 7; day++) {
    const sorted = windows
      .map((w, i) => ({ ...w, i }))
      .filter((w) => w.weekday === day)
      .sort((a, b) => wallTimeToMinutes(a.start) - wallTimeToMinutes(b.start));
    for (let k = 1; k < sorted.length; k++) {
      if (wallTimeToMinutes(sorted[k]!.start) < wallTimeToMinutes(sorted[k - 1]!.end)) {
        ctx.addIssue({ code: "custom", message: "overlap", path: [sorted[k]!.i] });
      }
    }
  }
});

export const timeOffSchema = z
  .object({
    practitionerId: z.union([z.uuid(), z.literal("").transform(() => null)]),
    startDate: civilDate,
    startTime: wallTime,
    endDate: civilDate,
    endTime: wallTime,
    reason: optionalText(200),
  })
  .refine((v) => `${v.endDate}T${v.endTime}` > `${v.startDate}T${v.startTime}`, {
    message: "endBeforeStart",
    path: ["endDate"],
  });

/** Longest export, in days counted inclusively. Keeps one request's work bounded. */
export const MAX_EXPORT_DAYS = 366;

export const exportRangeSchema = z
  .object({ from: civilDate, to: civilDate })
  .refine((v) => v.to >= v.from && daysBetween(v.from, v.to) < MAX_EXPORT_DAYS, { message: "invalidRange", path: ["to"] });

/** Field name to message key, for rendering next to inputs. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    out[key] ??= issue.message;
  }
  return out;
}
