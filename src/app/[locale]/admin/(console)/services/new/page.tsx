import { redirect } from "next/navigation";
import { localeAndMessages } from "@/i18n/server";
import { requireSession } from "@/server/session";
import { saveService } from "../../../actions";
import { serviceFormLabels } from "../labels";
import { ServiceForm } from "../service-form";

export default async function NewServicePage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{m.services.new}</h1>
      <ServiceForm
        action={saveService.bind(null, locale, null)}
        initial={{ nameEn: "", nameAr: "", durationMinutes: 30, bufferMinutes: 0, price: "", active: true }}
        labels={serviceFormLabels(m, clinic.currency)}
      />
    </div>
  );
}
