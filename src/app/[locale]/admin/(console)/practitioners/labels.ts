import type { Messages } from "@/i18n/messages";
import type { PractitionerFormLabels } from "./practitioner-form";

export function practitionerFormLabels(m: Messages): PractitionerFormLabels {
  return {
    nameEn: m.practitioners.nameEn,
    nameAr: m.practitioners.nameAr,
    titleEn: m.practitioners.titleEn,
    titleAr: m.practitioners.titleAr,
    active: m.practitioners.active,
    offers: m.practitioners.offers,
    save: m.common.save,
    saving: m.common.saving,
    saved: m.common.saved,
    errors: m.errors,
  };
}
