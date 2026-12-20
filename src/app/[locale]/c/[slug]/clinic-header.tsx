import { Pin } from "@/components/icons";
import type { Locale } from "@/i18n/config";
import { formatPhone } from "@/lib/phone";
import type { Clinic } from "@/server/schema";

export function ClinicHeader({ clinic, locale, children }: { clinic: Clinic; locale: Locale; children?: React.ReactNode }) {
  const ar = locale === "ar";
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{ar ? clinic.nameAr : clinic.nameEn}</h1>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Pin width={16} height={16} />
          {ar ? clinic.addressAr : clinic.addressEn}
        </span>
        {clinic.phone && (
          <a href={`tel:${clinic.phone}`} className="ltr-value hover:text-ink">
            {formatPhone(clinic.phone)}
          </a>
        )}
      </p>
      {children}
    </div>
  );
}
