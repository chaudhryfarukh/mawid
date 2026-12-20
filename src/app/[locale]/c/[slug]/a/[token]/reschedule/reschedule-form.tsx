"use client";

import { useActionState } from "react";
import { Alert, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { RescheduleFormState } from "../../../actions";
import { SlotChoices, type SlotGroup } from "../../../slot-choices";

export function RescheduleForm({
  action,
  groups,
  labels,
}: {
  action: (state: RescheduleFormState, form: FormData) => Promise<RescheduleFormState>;
  groups: SlotGroup[];
  labels: { legend: string; submit: string; submitting: string; errors: Record<string, string> };
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-6">
      {state.error && <Alert tone="error">{labels.errors[state.error]}</Alert>}
      <SlotChoices groups={groups} legend={labels.legend} />
      <SubmitButton label={labels.submit} pendingLabel={labels.submitting} className={`${primaryButtonClass} w-full sm:w-auto`} />
    </form>
  );
}
