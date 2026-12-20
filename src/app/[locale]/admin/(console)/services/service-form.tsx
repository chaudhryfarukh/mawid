"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../../actions";

export interface ServiceFormLabels {
  nameEn: string;
  nameAr: string;
  duration: string;
  buffer: string;
  bufferHint: string;
  price: string;
  priceHint: string;
  active: string;
  save: string;
  saving: string;
  errors: Record<string, string>;
}

export function ServiceForm({
  action,
  initial,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial: { nameEn: string; nameAr: string; durationMinutes: number; bufferMinutes: number; price: string; active: boolean };
  labels: ServiceFormLabels;
}) {
  const [state, formAction] = useActionState(action, {});
  const error = (name: string) => (state.fields?.[name] ? labels.errors[state.fields[name]] : undefined);

  return (
    <form action={formAction} className="max-w-xl space-y-5 rounded-xl border border-line bg-white p-6">
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.generic}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="nameEn" label={labels.nameEn} error={error("nameEn")}>
          {(aria) => <input {...aria} name="nameEn" dir="ltr" lang="en" required defaultValue={initial.nameEn} className={inputClass} />}
        </Field>
        <Field id="nameAr" label={labels.nameAr} error={error("nameAr")}>
          {(aria) => <input {...aria} name="nameAr" dir="rtl" lang="ar" required defaultValue={initial.nameAr} className={inputClass} />}
        </Field>
        <Field id="durationMinutes" label={labels.duration} error={error("durationMinutes")}>
          {(aria) => (
            <input {...aria} name="durationMinutes" type="number" min={5} max={480} step={5} required defaultValue={initial.durationMinutes} className={inputClass} />
          )}
        </Field>
        <Field id="bufferMinutes" label={labels.buffer} hint={labels.bufferHint} error={error("bufferMinutes")}>
          {(aria) => (
            <input {...aria} name="bufferMinutes" type="number" min={0} max={120} step={5} required defaultValue={initial.bufferMinutes} className={inputClass} />
          )}
        </Field>
        <Field id="price" label={labels.price} hint={labels.priceHint} error={error("price")}>
          {(aria) => (
            // step="any" because the allowed decimals depend on the currency; the server checks them.
            <input {...aria} name="price" type="number" min={0} step="any" inputMode="decimal" required defaultValue={initial.price} className={inputClass} />
          )}
        </Field>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="active" defaultChecked={initial.active} className="size-4 accent-brand-700" />
        <span>{labels.active}</span>
      </label>
      <SubmitButton label={labels.save} pendingLabel={labels.saving} className={primaryButtonClass} />
    </form>
  );
}
