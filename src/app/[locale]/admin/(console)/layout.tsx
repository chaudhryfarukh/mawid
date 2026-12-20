import { Suspense } from "react";
import { secondaryButtonClass } from "@/components/form";
import { LocaleSwitch } from "@/components/locale-switch";
import { Logo } from "@/components/site-header";
import { fill } from "@/i18n/format";
import { localeAndMessages } from "@/i18n/server";
import { requireSession } from "@/server/session";
import { signOut } from "../actions";
import { NavLinks } from "./nav-links";

export default async function ConsoleLayout({ children }: LayoutProps<"/[locale]/admin">) {
  const { locale, m } = await localeAndMessages();
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <Logo locale={locale} m={m} />
          <Suspense fallback={<div className="h-9 flex-1" />}>
            <AdminBar />
          </Suspense>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}

async function AdminBar() {
  const { locale, m } = await localeAndMessages();
  const { staff, clinic } = await requireSession(locale);
  const base = `/${locale}/admin`;
  const items = [
    { href: base, label: m.admin.schedule, paths: [base, `${base}/week`] },
    { href: `${base}/time-off`, label: m.admin.timeOff },
    ...(staff.role === "owner"
      ? [
          { href: `${base}/services`, label: m.admin.services },
          { href: `${base}/practitioners`, label: m.admin.practitioners },
          { href: `${base}/settings`, label: m.admin.settings },
        ]
      : []),
  ];

  return (
    <>
      <nav aria-label={m.admin.navLabel} className="order-last w-full lg:order-none lg:w-auto lg:flex-1">
        <NavLinks items={items} />
      </nav>
      <div className="flex items-center gap-3 text-sm">
        <span className="hidden text-end sm:block">
          <span className="block font-medium">{locale === "ar" ? clinic.nameAr : clinic.nameEn}</span>
          <span className="block text-muted">
            {fill(m.admin.signedInAs, { name: staff.name })} · {staff.role === "owner" ? m.admin.roleOwner : m.admin.roleStaff}
          </span>
        </span>
        <LocaleSwitch target={locale === "ar" ? "en" : "ar"} label={m.common.switchLanguage} title={m.common.switchLanguageLabel} />
        <form action={signOut.bind(null, locale)}>
          <button type="submit" className={`${secondaryButtonClass} text-sm`}>
            {m.admin.signOut}
          </button>
        </form>
      </div>
    </>
  );
}
