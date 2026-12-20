import { redirect } from "next/navigation";
import { localeAndMessages } from "@/i18n/server";
import { requireSession } from "@/server/session";
import { saveBookingRules } from "../../actions";
import { SettingsForm } from "./settings-form";

export default async function SettingsPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);

  return (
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
  );
}
