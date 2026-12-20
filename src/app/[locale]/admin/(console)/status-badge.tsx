import type { AppointmentStatus } from "@/server/schema";

const tones: Record<AppointmentStatus, string> = {
  booked: "bg-brand-50 text-brand-800 ring-brand-200",
  completed: "bg-stone-100 text-stone-700 ring-stone-300",
  no_show: "bg-amber-50 text-amber-900 ring-amber-300",
  cancelled: "bg-red-50 text-red-800 ring-red-200",
};

export function StatusBadge({ status, label }: { status: AppointmentStatus; label: string }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[status]}`}>
      {label}
    </span>
  );
}
