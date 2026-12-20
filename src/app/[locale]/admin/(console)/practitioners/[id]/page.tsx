import { notFound, redirect } from "next/navigation";
import { firstDayOfWeek, weekdayName } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { getPractitioner, listServices } from "@/server/catalog";
import { requireSession } from "@/server/session";
import { saveHours, savePractitionerProfile } from "../../../actions";
import { HoursForm } from "../hours-form";
import { practitionerFormLabels } from "../labels";
import { PractitionerForm } from "../practitioner-form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function PractitionerPage({ params }: PageProps<"/[locale]/admin/practitioners/[id]">) {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  const { id } = await params;
  const [practitioner, services] = await Promise.all([
    UUID.test(id) ? getPractitioner(clinic.id, id) : null,
    listServices(clinic.id),
  ]);
  if (!practitioner) notFound();

  const firstDay = firstDayOfWeek(clinic.country);
  const days = Array.from({ length: 7 }, (_, i) => (firstDay + i) % 7).map((weekday) => ({
    weekday,
    name: weekdayName(weekday, locale),
  }));

  return (
    <div className="max-w-3xl space-y-10">
      <section aria-labelledby="profile" className="space-y-4">
        <h1 id="profile" className="text-2xl font-semibold tracking-tight">
          {locale === "ar" ? practitioner.nameAr : practitioner.nameEn}
        </h1>
        <PractitionerForm
          action={savePractitionerProfile.bind(null, locale, practitioner.id)}
          initial={{
            nameEn: practitioner.nameEn,
            nameAr: practitioner.nameAr,
            titleEn: practitioner.titleEn,
            titleAr: practitioner.titleAr,
            active: practitioner.active,
            serviceIds: practitioner.serviceIds,
          }}
          services={services.map((s) => ({ id: s.id, name: locale === "ar" ? s.nameAr : s.nameEn }))}
          labels={practitionerFormLabels(m)}
        />
      </section>
      <section aria-labelledby="hours" className="space-y-4">
        <h2 id="hours" className="text-xl font-semibold">
          {m.practitioners.hours}
        </h2>
        <HoursForm
          action={saveHours.bind(null, locale, practitioner.id)}
          days={days}
          initial={practitioner.workingHours}
          labels={{
            hint: m.practitioners.hoursHint,
            firstWindow: m.practitioners.firstWindow,
            secondWindow: m.practitioners.secondWindow,
            from: m.practitioners.from,
            to: m.practitioners.to,
            save: m.practitioners.saveHours,
            saving: m.common.saving,
            saved: m.common.saved,
            errors: m.errors,
          }}
        />
      </section>
    </div>
  );
}
