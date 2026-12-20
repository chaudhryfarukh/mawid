import type { Locale } from "./config";
import { ar } from "./messages/ar";
import { en, type Messages } from "./messages/en";

const catalogs: Record<Locale, Messages> = { ar, en };

export function messages(locale: Locale): Messages {
  return catalogs[locale];
}

export type { Messages };
