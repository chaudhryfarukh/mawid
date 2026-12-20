import Link from "next/link";
import { localeAndMessages } from "@/i18n/server";

export default async function NotFound() {
  const { locale, m } = await localeAndMessages();
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6">
      <h1 className="text-2xl font-semibold">{m.common.notFoundTitle}</h1>
      <p className="text-muted">{m.common.notFoundBody}</p>
      <Link href={`/${locale}`} className="font-medium text-brand-700 underline underline-offset-4">
        {m.common.home}
      </Link>
    </main>
  );
}
