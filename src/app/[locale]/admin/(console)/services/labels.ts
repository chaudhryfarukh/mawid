import { fill } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import type { ServiceFormLabels } from "./service-form";

export function serviceFormLabels(m: Messages, currency: string): ServiceFormLabels {
  return {
    nameEn: m.services.nameEn,
    nameAr: m.services.nameAr,
    duration: m.services.duration,
    buffer: m.services.buffer,
    bufferHint: m.services.bufferHint,
    price: fill(m.services.price, { currency }),
    priceHint: m.services.priceHint,
    active: m.services.active,
    save: m.common.save,
    saving: m.common.saving,
    errors: m.errors,
  };
}
