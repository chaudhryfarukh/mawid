"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** `paths` lists the exact pathnames an item owns; without it, anything under `href` counts. */
export function NavLinks({ items }: { items: { href: string; label: string; paths?: string[] }[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-wrap gap-1">
      {items.map((item) => {
        const active = item.paths ? item.paths.includes(pathname) : pathname.startsWith(item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="block rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-stone-100 hover:text-ink aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-800"
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
