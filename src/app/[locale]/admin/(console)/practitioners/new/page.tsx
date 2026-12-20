import { redirect } from "next/navigation";
import { localeAndMessages } from "@/i18n/server";
import { listServices } from "@/server/catalog";
import { requireSession } from "@/server/session";
import { savePractitionerProfile } from "../../../actions";
import { practitionerFormLabels } from "../labels";
import { PractitionerForm } from "../practitioner-form";

export default async function NewPractitionerPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  const services = await listServices(clinic.id);

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{m.practitioners.new}</h1>
      <PractitionerForm
        action={savePractitionerProfile.bind(null, locale, null)}
        initial={{ nameEn: "", nameAr: "", titleEn: "", titleAr: "", active: true, serviceIds: [] }}
        services={services.map((s) => ({ id: s.id, name: locale === "ar" ? s.nameAr : s.nameEn }))}
        labels={practitionerFormLabels(m)}
      />
    </div>
  );
}
