"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { BookingFormState } from "./actions";
import { SlotChoices, type SlotGroup } from "./slot-choices";

export interface BookingFormLabels {
  legend: string;
  name: string;
  phone: string;
  phoneHint: string;
  email: string;
  optional: string;
  submit: string;
  submitting: string;
  honeypot: string;
  errors: Record<string, string>;
}

export function BookingForm({
  action,
  groups,
  serviceId,
  practitionerId,
  requestId,
  honeypotName,
  labels,
}: {
  action: (state: BookingFormState, form: FormData) => Promise<BookingFormState>;
  groups: SlotGroup[];
  serviceId: string;
  practitionerId: string;
  requestId: string;
  honeypotName: string;
  labels: BookingFormLabels;
}) {
  const [state, formAction] = useActionState(action, {});
  const fieldError = (name: string) => {
    const key = state.fields?.[name];
    return key ? (labels.errors[key] ?? labels.errors.generic) : undefined;
  };
  const values = state.values;

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <input type="hidden" name="requestId" value={requestId} />
      <div aria-hidden className="absolute -start-[9999px] h-px w-px overflow-hidden">
        <label>
          {labels.honeypot}
          <input type="text" name={honeypotName} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      {state.error && <Alert tone="error">{labels.errors[state.error]}</Alert>}

      <SlotChoices groups={groups} legend={labels.legend} checked={values?.start} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id="patientName" label={labels.name} error={fieldError("patientName")}>
            {(aria) => (
              <input
                {...aria}
                name="patientName"
                autoComplete="name"
                required
                maxLength={100}
                defaultValue={values?.patientName}
                className={inputClass}
              />
            )}
          </Field>
        </div>
        <Field id="patientPhone" label={labels.phone} hint={labels.phoneHint} error={fieldError("patientPhone")}>
          {(aria) => (
            <input
              {...aria}
              name="patientPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              required
              maxLength={40}
              defaultValue={values?.patientPhone}
              className={`${inputClass} rtl:text-right`}
            />
          )}
        </Field>
        <Field id="patientEmail" label={labels.email} optionalLabel={labels.optional} error={fieldError("patientEmail")}>
          {(aria) => (
            <input
              {...aria}
              name="patientEmail"
              type="email"
              autoComplete="email"
              dir="ltr"
              maxLength={254}
              defaultValue={values?.patientEmail}
              className={`${inputClass} rtl:text-right`}
            />
          )}
        </Field>
      </div>

      <SubmitButton label={labels.submit} pendingLabel={labels.submitting} className={`${primaryButtonClass} w-full sm:w-auto`} />
    </form>
  );
}
