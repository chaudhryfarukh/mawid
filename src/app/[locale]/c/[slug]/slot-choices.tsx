export interface SlotGroup {
  label: string;
  slots: { value: string; label: string }[];
}

/** Radio buttons for start times, grouped by part of day. Named `start` for the server actions. */
export function SlotChoices({ groups, legend, checked }: { groups: SlotGroup[]; legend: string; checked?: string }) {
  return (
    <fieldset className="space-y-4">
      <legend className="sr-only">{legend}</legend>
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
                  defaultChecked={checked === slot.value}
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
  );
}
