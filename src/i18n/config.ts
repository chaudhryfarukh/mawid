export const locales = ["ar", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

export function isLocale(value: string | undefined): value is Locale {
  return (locales as readonly string[]).includes(value ?? "");
}

export function dirOf(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

/*
 * The BCP 47 tag handed to Intl. Spelled out because the defaults drift
 * between ICU releases: plain "ar" currently formats with Latin digits while
 * "ar-SA" uses Arabic-Indic ones, and "ar-SA" has defaulted to the Hijri
 * calendar in the past. Clinic schedules are Gregorian, so we say so.
 */
export const intlTag: Record<Locale, string> = {
  ar: "ar-u-nu-arab-ca-gregory",
  en: "en-u-ca-gregory",
};

/** Pick a locale from an Accept-Language header, honouring q-values. */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return defaultLocale;
  const ranked = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { lang: tag.toLowerCase().split("-")[0] ?? "", q: q ? Number(q.slice(2)) : 1, index };
    })
    .filter((r) => r.lang && Number.isFinite(r.q) && r.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  return ranked.map((r) => r.lang).find(isLocale) ?? defaultLocale;
}
