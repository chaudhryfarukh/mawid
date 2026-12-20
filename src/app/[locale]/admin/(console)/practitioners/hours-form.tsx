"use client";

import { useActionState } from "react";
import { Alert, inputClass, primaryButtonClass } from "@/components/form";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "../../actions";

export interface HoursFormLabels {
  hint: string;
  firstWindow: string;
  secondWindow: string;
  from: string;
  to: string;
  save: string;
  saving: string;
  saved: string;
  errors: Record<string, string>;
}

/** A week as rows of up to two from/to pairs. Days are listed in the clinic's week order. */
export function HoursForm({
  action,
  days,
  initial,
  labels,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  days: { weekday: number; name: string }[];
  initial: { weekday: number; start: string; end: string }[];
  labels: HoursFormLabels;
}) {
  const [state, formAction] = useActionState(action, {});
  const windowsFor = (weekday: number) => initial.filter((w) => w.weekday === weekday);

  return (
    <form action={formAction} className="space-y-4 rounded-xl border border-line bg-white p-6">
      <p className="text-sm text-muted">{labels.hint}</p>
      {state.error && <Alert tone="error">{labels.errors[state.error] ?? labels.errors.generic}</Alert>}
      {state.ok && <Alert tone="success">{labels.saved}</Alert>}
      <div className="divide-y divide-line">
        {days.map(({ weekday, name }) => {
          const windows = windowsFor(weekday);
          return (
            <fieldset key={weekday} className="grid items-start gap-3 py-3 md:grid-cols-[7rem_1fr_1fr]">
              <legend className="contents">
                <span className="pt-2 font-medium">{name}</span>
              </legend>
              {[0, 1].map((w) => {
                const field = `d${weekday}w${w}`;
                const error = state.fields?.[field];
                const label = w === 0 ? labels.firstWindow : labels.secondWindow;
                return (
                  <div key={w} className="space-y-1">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2" role="group" aria-label={`${name}, ${label}`}>
                      <input
                        type="time"
                        name={`${field}start`}
                        aria-label={`${name}, ${label}, ${labels.from}`}
                        defaultValue={windows[w]?.start}
                        aria-invalid={error ? true : undefined}
                        className={`${inputClass} min-w-0 py-1.5`}
                      />
                      <span aria-hidden className="text-muted">–</span>
                      <input
                        type="time"
                        name={`${field}end`}
                        aria-label={`${name}, ${label}, ${labels.to}`}
                        defaultValue={windows[w]?.end}
                        aria-invalid={error ? true : undefined}
                        className={`${inputClass} min-w-0 py-1.5`}
                      />
                    </div>
                    {error && <p className="text-sm font-medium text-red-700">{labels.errors[error]}</p>}
                  </div>
                );
              })}
            </fieldset>
          );
        })}
      </div>
      <SubmitButton label={labels.save} pendingLabel={labels.saving} className={primaryButtonClass} />
    </form>
  );
}
