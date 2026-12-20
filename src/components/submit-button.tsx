"use client";

import { useFormStatus } from "react-dom";

/** Disables itself while the surrounding form's action runs, which also stops double submits. */
export function SubmitButton({
  label,
  pendingLabel,
  className,
  name,
  value,
}: {
  label: string;
  pendingLabel: string;
  className: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={className} name={name} value={value}>
      {pending ? pendingLabel : label}
    </button>
  );
}
