"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../../actions";

export interface PractitionerFormLabels {
  nameEn: string;
  nameAr: string;
  titleEn: string;
  titleAr: string;
  active: string;
  offers: string;
  save: string;
  saving: string;
  saved: string;
  errors: Record<string, string>;
}

export function PractitionerForm({
  action,
  initial,
  services,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial: { nameEn: string; nameAr: string; titleEn: string; titleAr: string; active: boolean; serviceIds: string[] };
  services: { id: string; name: string }[];
  labels: PractitionerFormLabels;
}) {
  const [state, formAction] = useActionState(action, {});
  const error = (name: string) => (state.fields?.[name] ? labels.errors[state.fields[name]] : undefined);

  return (
    <form action={formAction} className="space-y-5 rounded-xl border border-line bg-white p-6">
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.generic}</Alert>}
      {state.ok && <Alert tone="success">{labels.saved}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="nameEn" label={labels.nameEn} error={error("nameEn")}>
          {(aria) => <input {...aria} name="nameEn" dir="ltr" lang="en" required defaultValue={initial.nameEn} className={inputClass} />}
        </Field>
        <Field id="nameAr" label={labels.nameAr} error={error("nameAr")}>
          {(aria) => <input {...aria} name="nameAr" dir="rtl" lang="ar" required defaultValue={initial.nameAr} className={inputClass} />}
        </Field>
        <Field id="titleEn" label={labels.titleEn} error={error("titleEn")}>
          {(aria) => <input {...aria} name="titleEn" dir="ltr" lang="en" defaultValue={initial.titleEn} className={inputClass} />}
        </Field>
        <Field id="titleAr" label={labels.titleAr} error={error("titleAr")}>
          {(aria) => <input {...aria} name="titleAr" dir="rtl" lang="ar" defaultValue={initial.titleAr} className={inputClass} />}
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{labels.offers}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {services.map((s) => (
            <label key={s.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="serviceIds"
                value={s.id}
                defaultChecked={initial.serviceIds.includes(s.id)}
                className="size-4 accent-brand-700"
              />
              <span>{s.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="active" defaultChecked={initial.active} className="size-4 accent-brand-700" />
        <span>{labels.active}</span>
      </label>
      <SubmitButton label={labels.save} pendingLabel={labels.saving} className={primaryButtonClass} />
    </form>
  );
}
