"use client";

import { useActionState } from "react";
import { Alert, Field, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../actions";

export function LoginForm({
  action,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  labels: { email: string; password: string; submit: string; submitting: string; errors: Record<string, string> };
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-4">
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.badCredentials}</Alert>}
      <Field id="email" label={labels.email}>
        {(aria) => (
          <input {...aria} name="email" type="email" autoComplete="username" dir="ltr" required className={`${inputClass} rtl:text-right`} />
        )}
      </Field>
      <Field id="password" label={labels.password}>
        {(aria) => <input {...aria} name="password" type="password" autoComplete="current-password" required className={inputClass} />}
      </Field>
      <SubmitButton label={labels.submit} pendingLabel={labels.submitting} className={`${primaryButtonClass} w-full`} />
    </form>
  );
}
