"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../../actions";

export interface TimeOffFormLabels {
  who: string;
  wholeClinic: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  reason: string;
  optional: string;
  add: string;
  saving: string;
  saved: string;
  errors: Record<string, string>;
}

export function TimeOffForm({
  action,
  practitioners,
  today,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  practitioners: { id: string; name: string }[];
  today: string;
  labels: TimeOffFormLabels;
}) {
  const [state, formAction] = useActionState(action, {});
  const error = (name: string) => (state.fields?.[name] ? labels.errors[state.fields[name]] : undefined);

  return (
    <form action={formAction} className="space-y-4 rounded-xl border border-line bg-white p-6">
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.generic}</Alert>}
      {state.ok && <Alert tone="success">{labels.saved}</Alert>}
      <Field id="practitionerId" label={labels.who} error={error("practitionerId")}>
        {(aria) => (
          <select {...aria} name="practitionerId" className={inputClass} defaultValue="">
            <option value="">{labels.wholeClinic}</option>
            {practitioners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="startDate" label={labels.startDate} error={error("startDate")}>
          {(aria) => <input {...aria} type="date" name="startDate" required min={today} defaultValue={today} className={inputClass} />}
        </Field>
        <Field id="startTime" label={labels.startTime} error={error("startTime")}>
          {(aria) => <input {...aria} type="time" name="startTime" required defaultValue="00:00" className={inputClass} />}
        </Field>
        <Field id="endDate" label={labels.endDate} error={error("endDate")}>
          {(aria) => <input {...aria} type="date" name="endDate" required min={today} defaultValue={today} className={inputClass} />}
        </Field>
        <Field id="endTime" label={labels.endTime} error={error("endTime")}>
          {(aria) => <input {...aria} type="time" name="endTime" required defaultValue="23:59" className={inputClass} />}
        </Field>
      </div>
      <Field id="reason" label={labels.reason} optionalLabel={labels.optional} error={error("reason")}>
        {(aria) => <input {...aria} name="reason" maxLength={200} className={inputClass} />}
      </Field>
      <SubmitButton label={labels.add} pendingLabel={labels.saving} className={primaryButtonClass} />
    </form>
  );
}
