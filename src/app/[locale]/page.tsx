import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronForward } from "@/components/icons";
import { SiteHeader } from "@/components/site-header";
import { fill } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { listClinics } from "@/server/clinics";

export default async function Home() {
  const { locale, m } = await localeAndMessages();

  return (
    <>
      <SiteHeader locale={locale} m={m} />
      <main id="main" className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="max-w-2xl space-y-4">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{m.home.title}</h1>
          <p className="text-lg text-muted">{m.home.intro}</p>
        </div>

        <section aria-labelledby="demo-clinics" className="mt-12 space-y-4">
          <h2 id="demo-clinics" className="text-sm font-semibold tracking-wide text-muted uppercase">
            {m.home.demoClinics}
          </h2>
          <Suspense fallback={<p className="text-muted">{m.common.loading}</p>}>
            <ClinicList />
          </Suspense>
        </section>

        <p className="mt-12">
          <Link href={`/${locale}/admin`} className="font-medium text-brand-700 underline underline-offset-4">
            {m.home.staffSignIn}
          </Link>
        </p>
      </main>
    </>
  );
}

async function ClinicList() {
  const { locale, m } = await localeAndMessages();
  // Read the database per request, never at build time.
  await connection();
  const clinics = await listClinics();
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {clinics.map((c) => {
        const name = locale === "ar" ? c.nameAr : c.nameEn;
        return (
          <li key={c.slug}>
            <Link
              href={`/${locale}/c/${c.slug}`}
              className="group flex items-center justify-between gap-4 rounded-xl border border-line bg-white p-5 shadow-xs hover:border-brand-200"
            >
              <span>
                <span className="block font-semibold">{name}</span>
                <span className="block text-sm text-muted">
                  <span className="ltr-value">{c.timeZone}</span>
                </span>
              </span>
              <span className="sr-only">{fill(m.home.bookAt, { clinic: name })}</span>
              <ChevronForward className="text-brand-700 transition group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
