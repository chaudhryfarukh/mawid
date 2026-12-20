import type { Messages } from "@/i18n/messages";
import type { ServiceFormLabels } from "./service-form";

export function serviceFormLabels(m: Messages): ServiceFormLabels {
  return {
    nameEn: m.services.nameEn,
    nameAr: m.services.nameAr,
    duration: m.services.duration,
    buffer: m.services.buffer,
    bufferHint: m.services.bufferHint,
    active: m.services.active,
    save: m.common.save,
    saving: m.common.saving,
    errors: m.errors,
  };
}
