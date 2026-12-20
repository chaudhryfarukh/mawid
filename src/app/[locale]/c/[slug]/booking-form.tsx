"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { BookingFormState } from "./actions";

export interface SlotGroup {
  label: string;
  slots: { value: string; label: string }[];
}

export interface BookingFormLabels {
  legend: string;
  name: string;
  phone: string;
  phoneHint: string;
  email: string;
  optional: string;
  submit: string;
  submitting: string;
  errors: Record<string, string>;
}

export function BookingForm({
  action,
  groups,
  serviceId,
  practitionerId,
  requestId,
  labels,
}: {
  action: (state: BookingFormState, form: FormData) => Promise<BookingFormState>;
  groups: SlotGroup[];
  serviceId: string;
  practitionerId: string;
  requestId: string;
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

      {state.error && <Alert tone="error">{labels.errors[state.error]}</Alert>}

      <fieldset className="space-y-4">
        <legend className="sr-only">{labels.legend}</legend>
        {groups.map((group) => (
          <div key={group.label} className="space-y-2">
            <p className="text-sm font-medium text-muted" aria-hidden>
              {group.label}
            </p>
            <div className="flex flex-wrap gap-2">
              {group.slots.map((slot) => (
                <label
                  key={slot.value}
                  className="cursor-pointer rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium tabular-nums hover:border-brand-500 has-checked:border-brand-700 has-checked:bg-brand-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600"
                >
                  <input
                    type="radio"
                    name="start"
                    value={slot.value}
                    defaultChecked={values?.start === slot.value}
                    className="sr-only"
                    aria-label={`${group.label} ${slot.label}`}
                  />
                  {slot.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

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
