import { notFound } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { isLocale, type Locale } from "./config";
import { messages, type Messages } from "./messages";

/** The locale from the URL, for Server Components anywhere below the root layout. */
export async function currentLocale(): Promise<Locale> {
  const value = await rootLocale();
  if (!isLocale(value)) notFound();
  return value;
}

export async function localeAndMessages(): Promise<{ locale: Locale; m: Messages }> {
  const locale = await currentLocale();
  return { locale, m: messages(locale) };
}
