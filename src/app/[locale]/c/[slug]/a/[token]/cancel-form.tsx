"use client";

import { useActionState } from "react";
import { Alert, dangerButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { CancelFormState } from "../../actions";

export function CancelForm({
  action,
  labels,
}: {
  action: (state: CancelFormState) => Promise<CancelFormState>;
  labels: { cancel: string; cancelling: string; tooLate: string };
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      {state.outcome === "too_late" && <Alert tone="error">{labels.tooLate}</Alert>}
      <SubmitButton label={labels.cancel} pendingLabel={labels.cancelling} className={dangerButtonClass} />
    </form>
  );
}
