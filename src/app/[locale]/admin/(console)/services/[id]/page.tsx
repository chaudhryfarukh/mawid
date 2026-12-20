import { notFound, redirect } from "next/navigation";
import { localeAndMessages } from "@/i18n/server";
import { fromMinor, minorDigits } from "@/lib/money";
import { listServices } from "@/server/catalog";
import { requireSession } from "@/server/session";
import { saveService } from "../../../actions";
import { serviceFormLabels } from "../labels";
import { ServiceForm } from "../service-form";

export default async function EditServicePage({ params }: PageProps<"/[locale]/admin/services/[id]">) {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  const { id } = await params;
  const service = (await listServices(clinic.id)).find((s) => s.id === id);
  if (!service) notFound();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{m.services.edit}</h1>
      <ServiceForm
        action={saveService.bind(null, locale, service.id)}
        initial={{
          nameEn: service.nameEn,
          nameAr: service.nameAr,
          durationMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
          price: fromMinor(service.priceMinor, clinic.currency).toFixed(minorDigits(clinic.currency)),
          active: service.active,
        }}
        labels={serviceFormLabels(m, clinic.currency)}
      />
    </div>
  );
}
