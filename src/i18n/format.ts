import { fromMinor, minorDigits } from "@/lib/money";
import { type CivilDate } from "@/lib/time";
import { intlTag, type Locale } from "./config";

/*
 * All user-facing dates and times go through here, always with the clinic's
 * time zone: a patient booking a Riyadh clinic from London sees Riyadh times.
 */

const cache = new Map<string, Intl.DateTimeFormat>();

function dtf(locale: Locale, timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(intlTag[locale], { timeZone, ...options });
    cache.set(key, f);
  }
  return f;
}

export function formatTime(instant: Date, locale: Locale, timeZone: string): string {
  return dtf(locale, timeZone, { hour: "numeric", minute: "2-digit" }).format(instant);
}

export function formatDateTime(instant: Date, locale: Locale, timeZone: string): string {
  return dtf(locale, timeZone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(instant);
}

// Civil dates are formatted at noon UTC so no offset can roll them over.
const civilInstant = (date: CivilDate) => new Date(`${date}T12:00:00Z`);

export function formatDay(date: CivilDate, locale: Locale, style: "long" | "short" = "long"): string {
  const options: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { weekday: "short", day: "numeric", month: "short" };
  return dtf(locale, "UTC", options).format(civilInstant(date));
}

/** "December 20 – 26, 2026", with Intl deciding which parts the two ends share. */
export function formatDayRange(from: CivilDate, to: CivilDate, locale: Locale): string {
  return dtf(locale, "UTC", { day: "numeric", month: "long", year: "numeric" }).formatRange(civilInstant(from), civilInstant(to));
}

export function dayParts(date: CivilDate, locale: Locale) {
  const instant = civilInstant(date);
  return {
    weekday: dtf(locale, "UTC", { weekday: "short" }).format(instant),
    day: dtf(locale, "UTC", { day: "numeric" }).format(instant),
    month: dtf(locale, "UTC", { month: "short" }).format(instant),
  };
}

export function weekdayName(weekday: number, locale: Locale): string {
  // 2023-01-01 was a Sunday.
  return dtf(locale, "UTC", { weekday: "long" }).format(new Date(Date.UTC(2023, 0, 1 + weekday, 12)));
}

export function formatMinutes(minutes: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTag[locale], { style: "unit", unit: "minute", unitDisplay: "long" }).format(minutes);
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(intlTag[locale]).format(value);
}

/** "SAR 150", "$95.50", "١٥٠ ر.س."; whole amounts drop the zero decimals. */
export function formatPrice(minor: number, currency: string, locale: Locale): string {
  const digits = minorDigits(currency);
  const whole = minor % 10 ** digits === 0;
  return new Intl.NumberFormat(intlTag[locale], {
    style: "currency",
    currency,
    // A Toronto clinic's English page should say $, not CA$.
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: whole ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(fromMinor(minor, currency));
}

/** e.g. "Arabian Standard Time (GMT+3)" for a clinic's zone at a given moment. */
export function zoneLabel(timeZone: string, locale: Locale, at: Date): string {
  const part = (style: "longGeneric" | "shortOffset") =>
    dtf(locale, timeZone, { timeZoneName: style })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  return `${part("longGeneric")} (${part("shortOffset")})`;
}

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/**
 * Pick the plural form for `count` (Arabic has six) and substitute {count}.
 * A `zero` form also wins for exactly 0 in languages whose rules don't have
 * that category, like ICU's "=0", so English can say "No free times".
 */
export function plural(forms: PluralForms, count: number, locale: Locale): string {
  const rule = count === 0 && forms.zero ? "zero" : new Intl.PluralRules(intlTag[locale]).select(count);
  return (forms[rule] ?? forms.other).replace("{count}", formatNumber(count, locale));
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

type WeekInfo = { firstDay: number };

/** First day of the week in a country per CLDR, as 0 = Sunday ... 6 = Saturday. */
export function firstDayOfWeek(country: string): number {
  // Engines expose either the older `weekInfo` getter or the newer `getWeekInfo()`.
  const locale = new Intl.Locale(`und-${country}`) as Intl.Locale & { weekInfo?: WeekInfo; getWeekInfo?: () => WeekInfo };
  const info = locale.getWeekInfo?.() ?? locale.weekInfo;
  return (info?.firstDay ?? 1) % 7;
}
