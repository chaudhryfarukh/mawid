import Link from "next/link";
import { redirect } from "next/navigation";
import { primaryButtonClass } from "@/components/form";
import { formatMinutes, formatPrice } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { listServices } from "@/server/catalog";
import { requireSession } from "@/server/session";

export default async function ServicesPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  const services = await listServices(clinic.id);
  const ar = locale === "ar";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{m.services.title}</h1>
        <Link href={`/${locale}/admin/services/new`} className={primaryButtonClass}>
          {m.services.new}
        </Link>
      </div>
      {services.length === 0 ? (
        <p className="text-muted">{m.services.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-stone-50 text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.services.columnName}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.services.columnDuration}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.services.columnBuffer}</th>
                <th scope="col" className="px-4 py-2 text-end font-medium">{m.services.columnPrice}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.services.columnStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {services.map((s) => (
                <tr key={s.id} className="hover:bg-stone-50">
                  <td className="px-4 py-2.5">
                    <Link href={`/${locale}/admin/services/${s.id}`} className="font-medium text-brand-800 underline-offset-4 hover:underline">
                      {ar ? s.nameAr : s.nameEn}
                    </Link>
                    <span className="block text-muted" lang={ar ? "en" : "ar"}>{ar ? s.nameEn : s.nameAr}</span>
                  </td>
                  <td className="px-4 py-2.5">{formatMinutes(s.durationMinutes, locale)}</td>
                  <td className="px-4 py-2.5">{formatMinutes(s.bufferMinutes, locale)}</td>
                  <td className="px-4 py-2.5 text-end tabular-nums">{formatPrice(s.priceMinor, clinic.currency, locale)}</td>
                  <td className="px-4 py-2.5">{s.active ? m.services.active : m.services.hidden}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
