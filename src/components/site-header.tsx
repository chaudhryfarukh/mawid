import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { LocaleSwitch } from "./locale-switch";

export function Logo({ locale, m }: { locale: Locale; m: Messages }) {
  return (
    <Link href={`/${locale}`} className="flex items-center gap-2 font-semibold tracking-tight text-brand-800">
      <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-brand-700 text-sm text-white">
        {locale === "ar" ? "م" : "m"}
      </span>
      <span className="text-lg">{m.common.appName}</span>
    </Link>
  );
}

export function SiteHeader({ locale, m, children }: { locale: Locale; m: Messages; children?: ReactNode }) {
  const other = locale === "ar" ? "en" : "ar";
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Logo locale={locale} m={m} />
        <div className="flex items-center gap-3">
          {children}
          <Suspense
            fallback={
              <Link href={`/${other}`} hrefLang={other} className="text-sm font-medium">
                {m.common.switchLanguage}
              </Link>
            }
          >
            <LocaleSwitch target={other} label={m.common.switchLanguage} title={m.common.switchLanguageLabel} />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
