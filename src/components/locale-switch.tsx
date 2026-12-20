"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Globe } from "./icons";

/** Same page and query, other language. */
export function LocaleSwitch({ target, label, title }: { target: "ar" | "en"; label: string; title: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const rest = pathname.replace(/^\/(ar|en)(?=\/|$)/, "");
  const href = `/${target}${rest}${search ? `?${search}` : ""}`;

  return (
    <Link
      href={href}
      hrefLang={target}
      lang={target}
      title={title}
      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50"
    >
      <Globe width={16} height={16} />
      {label}
    </Link>
  );
}
