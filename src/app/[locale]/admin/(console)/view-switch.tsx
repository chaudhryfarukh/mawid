import Link from "next/link";

/** Day/week toggle shared by both calendar pages; each keeps the date in view. */
export function ViewSwitch({
  current,
  dayHref,
  weekHref,
  labels,
}: {
  current: "day" | "week";
  dayHref: string;
  weekHref: string;
  labels: { views: string; day: string; week: string };
}) {
  const item =
    "block rounded-md px-3 py-1.5 font-medium text-muted hover:text-ink aria-[current=page]:bg-brand-700 aria-[current=page]:text-white";
  return (
    <nav aria-label={labels.views}>
      <ul className="flex rounded-lg border border-line bg-white p-0.5 text-sm">
        <li>
          <Link href={dayHref} aria-current={current === "day" ? "page" : undefined} className={item}>
            {labels.day}
          </Link>
        </li>
        <li>
          <Link href={weekHref} aria-current={current === "week" ? "page" : undefined} className={item}>
            {labels.week}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
