import type { Locale } from "@/i18n/config";
import { fill, formatDateTime, formatDayRange, formatNumber } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import type { AuditEntry, Names } from "@/server/audit";

export interface ActivityText {
  summary: string;
  /** Extra facts shown under the summary, such as the new booking rules. */
  notes: string[];
}

/**
 * Text for one row of the activity list. Entries keep ISO instants and both
 * names, so the same row reads correctly in either language and in clinic time.
 */
export function describeActivity(entry: AuditEntry, m: Messages, locale: Locale, timeZone: string): ActivityText {
  const plain = (summary: string): ActivityText => ({ summary, notes: [] });
  const name = (n: Names | null) => (n === null ? m.activity.wholeClinic : locale === "ar" ? n.ar : n.en);
  const when = (iso: string) => formatDateTime(new Date(iso), locale, timeZone);
  const template = (m.activity.actions as Record<string, string | undefined>)[entry.action];
  // Rows written by a later version can carry actions this build doesn't know.
  if (template === undefined) return plain(entry.action);

  switch (entry.action) {
    case "appointment.cancelled":
      return plain(fill(template, entry.details));
    case "appointment.rescheduled":
      return plain(fill(template, { reference: entry.details.reference, from: when(entry.details.from), to: when(entry.details.to) }));
    case "appointment.status_changed": {
      const status = (m.status as Record<string, string | undefined>)[entry.details.status] ?? entry.details.status;
      return plain(fill(template, { reference: entry.details.reference, status }));
    }
    case "service.created":
    case "service.updated":
    case "practitioner.created":
    case "practitioner.updated":
      return plain(fill(template, { name: name(entry.details.name) }));
    case "hours.replaced":
      return plain(fill(template, { name: name(entry.details.practitioner) }));
    case "time_off.added":
    case "time_off.removed":
      return plain(
        fill(template, { name: name(entry.details.practitioner), from: when(entry.details.from), to: when(entry.details.to) }),
      );
    case "appointments.exported": {
      const { from, to, count } = entry.details;
      return plain(fill(template, { dates: formatDayRange(from, to, locale), count: formatNumber(count, locale) }));
    }
    case "booking_rules.updated": {
      const d = entry.details;
      return {
        summary: template,
        notes: [
          `${m.settings.slotInterval}: ${formatNumber(d.slotIntervalMinutes, locale)}`,
          `${m.settings.minNotice}: ${formatNumber(d.minNoticeMinutes, locale)}`,
          `${m.settings.maxAdvance}: ${formatNumber(d.maxAdvanceDays, locale)}`,
        ],
      };
    }
  }
}
