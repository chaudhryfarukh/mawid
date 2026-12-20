import Link from "next/link";
import { redirect } from "next/navigation";
import { primaryButtonClass } from "@/components/form";
import { localeAndMessages } from "@/i18n/server";
import { listPractitioners, listServices } from "@/server/catalog";
import { requireSession } from "@/server/session";

export default async function PractitionersPage() {
  const { locale, m } = await localeAndMessages();
  const { clinic, staff } = await requireSession(locale);
  if (staff.role !== "owner") redirect(`/${locale}/admin`);
  const [people, services] = await Promise.all([listPractitioners(clinic.id), listServices(clinic.id)]);
  const ar = locale === "ar";
  const serviceName = new Map(services.map((s) => [s.id, ar ? s.nameAr : s.nameEn]));
  const list = new Intl.ListFormat(locale, { style: "narrow", type: "conjunction" });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{m.practitioners.title}</h1>
        <Link href={`/${locale}/admin/practitioners/new`} className={primaryButtonClass}>
          {m.practitioners.new}
        </Link>
      </div>
      {people.length === 0 ? (
        <p className="text-muted">{m.practitioners.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-stone-50 text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.practitioners.columnName}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.practitioners.columnServices}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{m.practitioners.columnStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.map((p) => (
                <tr key={p.id} className="hover:bg-stone-50">
                  <td className="px-4 py-2.5">
                    <Link href={`/${locale}/admin/practitioners/${p.id}`} className="font-medium text-brand-800 underline-offset-4 hover:underline">
                      {ar ? p.nameAr : p.nameEn}
                    </Link>
                    <span className="block text-muted">{ar ? p.titleAr : p.titleEn}</span>
                  </td>
                  <td className="px-4 py-2.5">{list.format(p.serviceIds.map((id) => serviceName.get(id) ?? ""))}</td>
                  <td className="px-4 py-2.5">{p.active ? m.practitioners.active : m.practitioners.inactive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
