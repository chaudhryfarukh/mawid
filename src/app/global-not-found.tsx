import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "./globals.css";
import type { Metadata } from "next";
import { messages } from "@/i18n/messages";

const en = messages("en");
const ar = messages("ar");

export const metadata: Metadata = { title: `${en.common.notFoundTitle} · ${en.common.appName}` };

/**
 * For URLs that match no route at all. There is no locale to go on here, so
 * the page says the same thing in both languages, each marked with its own
 * lang and direction.
 */
export default function GlobalNotFound() {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-dvh">
        <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-10 px-6">
          {[
            { locale: "en", dir: "ltr", m: en },
            { locale: "ar", dir: "rtl", m: ar },
          ].map(({ locale, dir, m }, i) => (
            <section key={locale} lang={locale} dir={dir} className="space-y-3">
              {i === 0 ? (
                <h1 className="text-2xl font-semibold">{m.common.notFoundTitle}</h1>
              ) : (
                <h2 className="text-2xl font-semibold">{m.common.notFoundTitle}</h2>
              )}
              <p className="text-muted">{m.common.notFoundBody}</p>
              <a href={`/${locale}`} className="font-medium text-brand-700 underline underline-offset-4">
                {m.common.home}
              </a>
            </section>
          ))}
        </main>
      </body>
    </html>
  );
}
