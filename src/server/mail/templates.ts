import type { Locale } from "@/i18n/config";
import { fill, formatDateTime, formatDay, formatMinutes, formatPrice, formatTime, zoneLabel } from "@/i18n/format";
import { messages } from "@/i18n/messages";
import { calendarFile } from "@/lib/ics";
import { formatPhone } from "@/lib/phone";
import { instantToCivil } from "@/lib/time";

/*
 * Confirmation emails, written in the language the patient booked in. Every
 * value that came from a form is escaped for the HTML part; the plain-text
 * part wraps left-to-right runs in Unicode isolates so an Arabic line
 * doesn't scramble a phone number or reference.
 */

export interface Confirmation {
  kind: "booked" | "moved";
  locale: Locale;
  patientName: string;
  clinic: { name: string; address: string; phone: string | null; timeZone: string; currency: string };
  service: { name: string; durationMinutes: number; priceMinor: number };
  practitionerName: string;
  startsAt: Date;
  endsAt: Date;
  reference: string;
  manageUrl: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** First-strong isolate for plain text, so "+966 52 ..." keeps its order inside an Arabic sentence. */
const isolate = (value: string, locale: Locale) => (locale === "ar" ? `\u2066${value}\u2069` : value);

function details(c: Confirmation) {
  const t = messages(c.locale).email;
  const { clinic } = c;
  return [
    [t.when, `${formatDateTime(c.startsAt, c.locale, clinic.timeZone)} (${zoneLabel(clinic.timeZone, c.locale, c.startsAt)})`, false],
    [
      t.service,
      `${c.service.name} (${formatMinutes(c.service.durationMinutes, c.locale)}, ${formatPrice(c.service.priceMinor, clinic.currency, c.locale)})`,
      false,
    ],
    [t.practitioner, c.practitionerName, false],
    [t.reference, c.reference, true],
    ...(clinic.address ? [[t.address, clinic.address, false] as const] : []),
  ] as const;
}

export function confirmationEmail(c: Confirmation): RenderedEmail {
  const t = messages(c.locale).email;
  const { clinic } = c;
  const day = instantToCivil(c.startsAt, clinic.timeZone).date;
  const when = `${formatDay(day, c.locale, "short")} ${formatTime(c.startsAt, c.locale, clinic.timeZone)}`;
  const subject = fill(c.kind === "booked" ? t.bookedSubject : t.movedSubject, { service: c.service.name, when });
  const intro = fill(c.kind === "booked" ? t.bookedIntro : t.movedIntro, { clinic: clinic.name });
  const greeting = fill(t.greeting, { name: c.patientName });
  const phone = clinic.phone ? formatPhone(clinic.phone) : null;
  const rows = details(c);

  const text = [
    greeting,
    "",
    intro,
    "",
    ...rows.map(([label, value, ltr]) => `${label}: ${ltr ? isolate(value, c.locale) : value}`),
    "",
    t.manage,
    isolate(c.manageUrl, c.locale),
    t.private,
    "",
    t.calendar,
    "",
    clinic.name,
    ...(phone ? [isolate(phone, c.locale)] : []),
    "",
  ].join("\n");

  const ar = c.locale === "ar";
  const align = ar ? "right" : "left";
  const cell = `padding:6px 0;vertical-align:top;text-align:${align}`;
  const html = `<!doctype html>
<html lang="${c.locale}" dir="${ar ? "rtl" : "ltr"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f5f5f4;color:#1c1917;font-family:${ar ? "Tahoma,Arial" : "-apple-system,Segoe UI,Arial"},sans-serif;font-size:15px;line-height:1.6">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:12px;padding:24px;direction:${ar ? "rtl" : "ltr"};text-align:${align}">
<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px;font-weight:600">${escapeHtml(intro)}</p>
<table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 20px">
${rows
  .map(
    ([label, value, ltr]) =>
      `<tr><th scope="row" style="${cell};${ar ? "padding-left" : "padding-right"}:16px;font-weight:400;color:#57534e;white-space:nowrap">${escapeHtml(label)}</th><td style="${cell};font-weight:600">${ltr ? `<bdi dir="ltr">${escapeHtml(value)}</bdi>` : escapeHtml(value)}</td></tr>`,
  )
  .join("\n")}
</table>
<p style="margin:0 0 12px">${escapeHtml(t.manage)}</p>
<p style="margin:0 0 12px"><a href="${escapeHtml(c.manageUrl)}" style="display:inline-block;background:#19665a;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(t.manageButton)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#57534e">${escapeHtml(t.private)}</p>
<p style="margin:0 0 16px;font-size:13px;color:#57534e">${escapeHtml(t.calendar)}</p>
<p style="margin:0;font-size:13px;color:#57534e">${escapeHtml(clinic.name)}${phone ? `<br><bdi dir="ltr">${escapeHtml(phone)}</bdi>` : ""}</p>
</div>
</body>
</html>
`;
  return { subject, text, html };
}

/** The .ics attachment. `uid` must not change between versions; `sequence` must grow. */
export function confirmationInvite(c: Confirmation, uid: string, sequence: number, now: Date): string {
  const t = messages(c.locale).email;
  return calendarFile({
    uid,
    sequence,
    start: c.startsAt,
    end: c.endsAt,
    stamp: now,
    summary: fill(t.eventTitle, { service: c.service.name, clinic: c.clinic.name }),
    location: c.clinic.address,
    description: `${t.reference}: ${c.reference}\n${t.practitioner}: ${c.practitionerName}\n${c.manageUrl}`,
    url: c.manageUrl,
  });
}
