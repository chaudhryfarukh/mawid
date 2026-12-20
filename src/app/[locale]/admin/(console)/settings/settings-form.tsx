"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../../actions";

export function SettingsForm({
  action,
  initial,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial: { slotIntervalMinutes: number; minNoticeMinutes: number; maxAdvanceDays: number };
  labels: {
    slotInterval: string;
    minNotice: string;
    minNoticeHint: string;
    maxAdvance: string;
    maxAdvanceHint: string;
    save: string;
    saving: string;
    saved: string;
    errors: Record<string, string>;
  };
}) {
  const [state, formAction] = useActionState(action, {});
  const error = (name: string) => (state.fields?.[name] ? labels.errors[state.fields[name]] : undefined);

  return (
    <form action={formAction} className="max-w-xl space-y-5 rounded-xl border border-line bg-white p-6">
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.generic}</Alert>}
      {state.ok && <Alert tone="success">{labels.saved}</Alert>}
      <Field id="slotIntervalMinutes" label={labels.slotInterval} error={error("slotIntervalMinutes")}>
        {(aria) => (
          <input {...aria} type="number" name="slotIntervalMinutes" min={5} max={120} step={5} required defaultValue={initial.slotIntervalMinutes} className={inputClass} />
        )}
      </Field>
      <Field id="minNoticeMinutes" label={labels.minNotice} hint={labels.minNoticeHint} error={error("minNoticeMinutes")}>
        {(aria) => (
          <input {...aria} type="number" name="minNoticeMinutes" min={0} max={10080} step={15} required defaultValue={initial.minNoticeMinutes} className={inputClass} />
        )}
      </Field>
      <Field id="maxAdvanceDays" label={labels.maxAdvance} hint={labels.maxAdvanceHint} error={error("maxAdvanceDays")}>
        {(aria) => (
          <input {...aria} type="number" name="maxAdvanceDays" min={1} max={365} required defaultValue={initial.maxAdvanceDays} className={inputClass} />
        )}
      </Field>
      <SubmitButton label={labels.save} pendingLabel={labels.saving} className={primaryButtonClass} />
    </form>
  );
}
